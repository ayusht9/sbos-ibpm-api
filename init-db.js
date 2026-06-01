const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const dbPath = process.env.DB_PATH || path.join(__dirname, 'database.sqlite');
const jsonPath = path.join(__dirname, 'overall_response.json');

// Delete existing DB
if (fs.existsSync(dbPath)) {
    fs.unlinkSync(dbPath);
}

const db = new sqlite3.Database(dbPath);

// Read JSON
const rawData = fs.readFileSync(jsonPath, 'utf-8');
const templateData = JSON.parse(rawData);

db.serialize(() => {
    console.log("Initializing database schema...");
    
    // Create users table for auth
    db.run(`CREATE TABLE IF NOT EXISTS users (
        bc_code TEXT PRIMARY KEY,
        password TEXT
    )`);

    // Create agent_summary table
    db.run(`CREATE TABLE IF NOT EXISTS agent_summary (
        bc_code TEXT PRIMARY KEY,
        display_name TEXT,
        bc_activity_status TEXT,
        branch_code TEXT,
        region_code TEXT,
        hierarchy_level TEXT,
        updated_at TEXT
    )`);

    // Create module_data table
    db.run(`CREATE TABLE IF NOT EXISTS module_data (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        bc_code TEXT,
        module_name TEXT,
        payload TEXT,
        UNIQUE(bc_code, module_name)
    )`);

    console.log("Generating lot of sample data (100 agents)...");
    
    db.run('BEGIN TRANSACTION');

    const stmtUser = db.prepare('INSERT INTO users VALUES (?, ?)');
    const stmtAgent = db.prepare('INSERT INTO agent_summary VALUES (?, ?, ?, ?, ?, ?, ?)');
    const stmtModule = db.prepare('INSERT INTO module_data (bc_code, module_name, payload) VALUES (?, ?, ?)');

    const modules = ['TCM', 'ARM', 'SPM', 'autopay', 'EAPRM', 'ADRM', 'AAM', 'recommendations', 'consents'];

    // Generate 100 agents from BC00012300 to BC00012399
    // BC00012345 is included.
    for (let i = 0; i < 100; i++) {
        const bcCode = `BC000123${i.toString().padStart(2, '0')}`;
        
        // Users (Password is same as bc_code)
        stmtUser.run(bcCode, bcCode);

        // Agent Summary
        const summary = templateData.agent_summary || {};
        stmtAgent.run(
            bcCode,
            `${summary.display_name} ${i}`,
            summary.bc_activity_status,
            summary.branch_code,
            summary.region_code,
            summary.hierarchy_level,
            summary.updated_at
        );

        // Modules
        for (const mod of modules) {
            if (templateData[mod]) {
                // To make it slightly unique, we could manipulate it, but deep copy and stringify is fine for "lot of data"
                stmtModule.run(bcCode, mod, JSON.stringify(templateData[mod]));
            }
        }
    }

    stmtUser.finalize();
    stmtAgent.finalize();
    stmtModule.finalize();

    db.run('COMMIT', () => {
        console.log("Database successfully populated with 100 records!");
        db.close();
    });
});
