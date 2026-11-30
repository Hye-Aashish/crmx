module.exports = {
  apps: [
    {
      name: 'crmx-server',
      script: 'dist/server.js',
      instances: 1,
      autorestart: true,
      watch: false,
      env_production: {
        NODE_ENV: 'production',
        PORT: 5000,
        CLIENT_URL: 'https://crmjewls.nexprism.com,https://www.crmjewls.nexprism.com'
      }
    }
  ]
};
