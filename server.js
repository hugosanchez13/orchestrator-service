require('dotenv').config();
const app = require('./src/app');

const PORT = process.env.PORT || 8080;

app.listen(PORT, () => {
    console.log(`orchestrator-service escuchando en el puerto ${PORT}`);
    console.log(`  ACQUISITION_URL = ${process.env.ACQUISITION_URL}`);
    console.log(`  PREDICTION_URL  = ${process.env.PREDICTION_URL}`);
});