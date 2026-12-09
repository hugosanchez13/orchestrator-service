// aquí llamadas HTTP a los otros microservicios y la composición de la respuesta
const { randomUUID } = require('node:crypto');

// URLs de los otros microservicios (vienen del .env / docker-compose)
const ACQUISITION_URL = process.env.ACQUISITION_URL;
const PREDICTION_URL = process.env.PREDICTION_URL;

// Tiempo máximo para TODO el flujo (acquisition + prediction)
const TIMEOUT_MS = Number(process.env.REQUEST_TIMEOUT_MS) || 15000;

// Error propio para indicar al controller qué código HTTP devolver (502 / 504)
class UpstreamError extends Error {
    constructor(status, message, details) {
        super(message);
        this.status = status;
        this.details = details;
    }
}

// Hace un POST con JSON a otro microservicio y traduce los fallos a 502/504
async function postJson(url, body, serviceName, correlationId, signal) {
    let response;

    try {
        response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Correlation-Id': correlationId
            },
            body: JSON.stringify(body),
            signal // si se agota el tiempo, fetch lanza un TimeoutError
        });
    } catch (error) {
        if (error.name === 'TimeoutError') {
            throw new UpstreamError(504, `El flujo superó ${TIMEOUT_MS} ms esperando a ${serviceName}`);
        }
        // Servicio caído, DNS, conexión rechazada...
        throw new UpstreamError(502, `No se pudo conectar con ${serviceName}`, error.cause?.code || error.message);
    }

    let data = null;
    try {
        data = await response.json();
    } catch (error) {
        if (error.name === 'TimeoutError') {
            throw new UpstreamError(504, `El flujo superó ${TIMEOUT_MS} ms esperando a ${serviceName}`);
        }
        // respuesta sin JSON: se trata abajo
    }

    if (!response.ok) {
        throw new UpstreamError(502, `${serviceName} respondió con estado ${response.status}`, data);
    }
    if (data === null) {
        throw new UpstreamError(502, `${serviceName} devolvió una respuesta que no es JSON`);
    }

    return data;
}

// Flujo completo: adquirir muestra -> predecir -> respuesta compacta
async function runExecution() {
    const correlationId = randomUUID();           // para seguir la petición en los logs de los 3 servicios
    const signal = AbortSignal.timeout(TIMEOUT_MS); // un único límite para todo el flujo

    console.log(`[${correlationId}] Inicio de ejecución`);

    // 1) Pedir una muestra nueva a acquisition-service
    const sample = await postJson(ACQUISITION_URL, {}, 'acquisition-service', correlationId, signal);

    if (!sample.dataId || !Array.isArray(sample.features) || sample.features.length !== 7) {
        throw new UpstreamError(502, 'acquisition-service devolvió una muestra con formato inválido', sample);
    }
    console.log(`[${correlationId}] Muestra obtenida: ${sample.dataId}`);

    // 2) Enviar las features a prediction-service
    const prediction = await postJson(
        PREDICTION_URL,
        {
            features: sample.features,
            meta: {
                dataId: sample.dataId,
                source: 'orchestrator',
                correlationId
            }
        },
        'prediction-service',
        correlationId,
        signal
    );

    if (!prediction.predictionId || typeof prediction.prediction !== 'number') {
        throw new UpstreamError(502, 'prediction-service devolvió una predicción con formato inválido', prediction);
    }
    console.log(`[${correlationId}] Predicción: ${prediction.prediction}`);

    // 3) Respuesta compacta para el frontend (contrato de POST /executions)
    return {
        dataId: sample.dataId,
        predictionId: prediction.predictionId,
        prediction: prediction.prediction,
        timestamp: prediction.timestamp || new Date().toISOString()
    };
}

module.exports = {
    runExecution,
    UpstreamError
};