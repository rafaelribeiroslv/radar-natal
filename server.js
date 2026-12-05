const express = require('express');
const cors = require('cors');
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());

const NATAL_URL = 'https://www.waze.com/live-map/api/georss?top=-5.6950&bottom=-5.9050&left=-35.2950&right=-35.1500&env=row&types=alerts';

app.get('/', (req, res) => {
    res.send('Servidor Radar Natal Online! Acesse /api/blitz-natal');
});

app.get('/api/blitz-natal', async (req, res) => {
    try {
        const response = await fetch(NATAL_URL, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36',
                'Referer': 'https://www.waze.com/pt-BR/live-map',
                'Accept': 'application/json, text/plain, */*'
            }
        });

        if (!response.ok) throw new Error(`Status Waze: ${response.status}`);

        const data = await response.json();
        const alerts = data.alerts || [];

        const policeAlerts = alerts
            .filter(item => item.type === 'POLICE')
            .map(item => ({
                id: item.uuid,
                message: 'Possível Blitz',
                street: item.street || 'Via não informada no mapa',
                neighborhood: item.city || 'Natal - RN',
                timestamp: item.pubMillis || Date.now(),
                lat: item.location?.y,
                lng: item.location?.x,
                reliability: item.reliability || 5
            }));

        res.json({
            sucesso: true,
            total: policeAlerts.length,
            alertas: policeAlerts
        });
    } catch (error) {
        res.status(500).json({ sucesso: false, erro: error.message });
    }
});

app.listen(PORT, () => {
    console.log(`Servidor rodando na porta ${PORT}`);
});
