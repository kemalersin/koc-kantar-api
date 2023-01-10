import sql from "mssql";

export default {
  env: process.env.NODE_ENV || "development",

  appName: process.env.APP_NAME || "kantar-api",
  appVersion: process.env.APP_VERSION || "0.1.0",
  
  port: Number(process.env.APP_PORT) || 9000,

  secret: process.env.SECRET || "app-secret",

  connectKey: process.env.APP_CONNECT_KEY,

  erpClientToken: process.env.ERP_CLIENT_TOKEN,
  erpAccessTokenTimeout: process.env.ERP_ACCESS_TOKEN_TIMEOUT || 30,

  erpUsername: process.env.ERP_USERNAME || "LOGO",
  erpPassword: process.env.ERP_PASSWORD || "LOGO",
  erpFirmNr: ("000" + +(process.env.ERP_FIRMNR || 1)).slice(-3) || "001",
  erpPeriodNr: ("00" + +(process.env.ERP_PERIODNR || 1)).slice(-2) || "01",  
  
  erpServiceUrl: process.env.ERP_SERVICE_URL || "http://localhost:32001",

  erpAccessToken: null,
  erpAccessTokenGeneratedAt: new Date(0),
  erpReconnectNextTime: false,

  sql: sql,

  dbConfig: {
    user: process.env.ERP_DB_USER || "",
    password: process.env.ERP_DB_PASSWORD || "",
    server: process.env.ERP_DB_SERVER || "",
    database: process.env.ERP_DB_DATABASE || "",
    options: {
      trustServerCertificate: true
    }
  },
  
  publicDir: `${process.cwd()}/public`,

  openResources: {
    path: [
      {
        url: "/auth",
        methods: ["POST"],
      },   
      {
        url: "/users/years",
        methods: ["GET"],
      },         
      {
        url: "/weighbridges/set-weight",
        methods: ["POST"],
      },      
      {
        url: /\/public/i
      }
    ],
  }  
};
