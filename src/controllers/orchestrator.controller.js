//Aquí recibe la petición HTTP, llama al service y convierte el resultado en una respuesta
const orchestratorService = require('../services/orchestrator.service');

// GET /health
function health(req, res) {
    res.status(200).json({
        status: 'ok',
        service: 'orchestrator-service'
    });
}

// POST /executions
async function executions(req, res) {
    try {
        const result = await orchestratorService.runExecution();
        res.status(200).json(result);

    } catch (error) {
        console.error('[executions]', error.message, error.details ?? '');

        // 502: error de acquisition/prediction | 504: timeout del flujo
        if (error.status === 502 || error.status === 504) {
            return res.status(error.status).json({
                error: error.status === 502 ? 'Bad Gateway' : 'Gateway Timeout',
                message: error.message
            });
        }

        // 500: fallo inesperado del propio orquestador
        res.status(500).json({
            error: 'Internal Server Error',
            message: 'Error inesperado en el orquestador'
        });
    }
}

module.exports = {
    health,
    executions
};
