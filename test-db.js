const { initDatabase } = require('./src/database/database');
const path = require('path');
const os = require('os');

// Mock electron app object
const mockApp = {
    getPath: (name) => {
        if (name === 'userData') return path.join(os.tmpdir(), 'patisserie-test-' + Date.now());
        return os.tmpdir();
    }
};

try {
    console.log('Testing database initialization...');
    initDatabase(mockApp);
    console.log('✅ Database initialized successfully in test mode');
    process.exit(0);
} catch (error) {
    console.error('❌ Database initialization failed:', error);
    process.exit(1);
}
