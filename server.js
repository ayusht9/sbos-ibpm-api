const express = require('express');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yamljs');

const app = express();
const PORT = 8000;
const dbPath = process.env.DB_PATH || path.join(__dirname, 'database.sqlite');

// Load Swagger document
const swaggerDocument = YAML.load(path.join(__dirname, 'swagger.yaml'));

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));


app.use(cors());
app.use(express.json());

// Set up basic authentication middleware using the database
const authMiddleware = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
        res.set('WWW-Authenticate', 'Basic realm="401"');
        return res.status(401).json({ error: 'Authentication required' });
    }

    const auth = Buffer.from(authHeader.split(' ')[1], 'base64').toString().split(':');
    const user = auth[0];
    const pass = auth[1];

    const db = new sqlite3.Database(dbPath);
    db.get('SELECT * FROM users WHERE bc_code = ? AND password = ?', [user, pass], (err, row) => {
        if (err || !row) {
            db.close();
            res.set('WWW-Authenticate', 'Basic realm="401"');
            return res.status(401).json({ error: 'Invalid credentials' });
        }
        req.user = user; // Attach bc_code to request
        db.close();
        next();
    });
};

// Apply auth middleware to our base route
const router = express.Router();
router.use(authMiddleware);

// Helper function to query DB
const getModuleData = (bcCode, moduleName) => {
    return new Promise((resolve, reject) => {
        const db = new sqlite3.Database(dbPath);
        // Map names (handle lowercase / typos from request)
        const nameMap = {
            'tcm': 'TCM',
            'spm': 'SPM',
            'arm': 'ARM',
            'autopay': 'autopay',
            'eaprm': 'EAPRM',
            'adrm': 'ADRM',
            'aam': 'AAM',
            'recommendation': 'recommendations',
            'recommendations': 'recommendations',
            'concent': 'consents',
            'consent': 'consents',
            'consents': 'consents'
        };
        const dbModuleName = nameMap[moduleName.toLowerCase()] || moduleName;

        db.get('SELECT payload FROM module_data WHERE bc_code = ? AND module_name = ?', [bcCode, dbModuleName], (err, row) => {
            db.close();
            if (err) reject(err);
            else resolve(row ? JSON.parse(row.payload) : null);
        });
    });
};

const getAgentSummary = (bcCode) => {
    return new Promise((resolve, reject) => {
        const db = new sqlite3.Database(dbPath);
        db.get('SELECT * FROM agent_summary WHERE bc_code = ?', [bcCode], (err, row) => {
            db.close();
            if (err) reject(err);
            else resolve(row || null);
        });
    });
};

// 1. Overall Data
router.get('/', async (req, res) => {
    try {
        const bcCode = req.user;
        const response = {};
        
        const summary = await getAgentSummary(bcCode);
        if (summary) {
            summary.agent_code = summary.bc_code; // Map back
            delete summary.bc_code;
            response.agent_summary = summary;
        }

        const modules = ['TCM', 'ARM', 'SPM', 'autopay', 'EAPRM', 'ADRM', 'AAM', 'recommendations', 'consents'];
        for (const mod of modules) {
            const data = await getModuleData(bcCode, mod);
            if (data) response[mod] = data;
        }

        res.json(response);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 2. Agent Summary
router.get('/agent_summary', async (req, res) => {
    try {
        const summary = await getAgentSummary(req.user);
        if (!summary) return res.status(404).json({ error: 'Not found' });
        summary.agent_code = summary.bc_code;
        delete summary.bc_code;
        res.json(summary);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 3. Dynamic sub-module requests (e.g., /spm/recommendations, /tcm/consents)
router.get('/:module/:submodule', async (req, res) => {
    try {
        const moduleName = req.params.module;
        const submoduleName = req.params.submodule;
        
        // Map common spellings to the canonical keys
        const subMap = {
            'recommendation': 'recommendations',
            'recommendations': 'recommendations',
            'concent': 'consents',
            'consent': 'consents',
            'consents': 'consents'
        };
        const actualSubmodule = subMap[submoduleName.toLowerCase()];
        
        if (!actualSubmodule) {
            return res.status(404).json({ error: 'Invalid submodule. Expected recommendations or consents.' });
        }

        const data = await getModuleData(req.user, moduleName);
        if (!data) return res.status(404).json({ error: 'Module not found' });
        
        // For some objects in overall_response.json, `recommendations` could be singular `recommendation`.
        // Let's try both actualSubmodule or the raw module key.
        let subData = data[actualSubmodule] || data[submoduleName.toLowerCase()] || data[actualSubmodule.replace(/s$/, '')];

        if (!subData) {
            return res.status(404).json({ error: `${actualSubmodule} not found for this module` });
        }
        res.json(subData);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 4. Dynamic Module Data (tcm, spm, recommendations, consents, etc.)
router.get('/:module', async (req, res) => {
    try {
        const moduleName = req.params.module;
        const data = await getModuleData(req.user, moduleName);
        if (!data) return res.status(404).json({ error: 'Module not found' });
        res.json(data);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


// Mount router
app.use('/sbos-ibpm/v1/data', router);

app.listen(PORT, () => {
    console.log(`Node.js API running on http://localhost:${PORT}`);
    console.log(`Test Overall: http://localhost:${PORT}/sbos-ibpm/v1/data`);
    console.log(`Auth required (e.g. Username: BC00012345, Password: BC00012345)`);
});
