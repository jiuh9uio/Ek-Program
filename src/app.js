'use strict';
/** Baut Datenbank, Router und HTTP-Server zusammen (auch für Tests nutzbar). */
const { Db } = require('./db');
const { Router } = require('./http/core');
const { createServer } = require('./http/server');

function createApp(config, log = console) {
  const db = new Db(config.dbFile);
  const router = new Router();
  const runtime = {};
  require('./routes/auth')(router, { config });
  require('./routes/master')(router);
  require('./routes/articles')(router);
  require('./routes/mode')(router);
  require('./routes/lists')(router);
  require('./routes/counts')(router);
  require('./routes/codes')(router);
  require('./routes/warehouse')(router);
  require('./routes/rounds')(router);
  require('./routes/refills')(router);
  require('./routes/deliverynotes')(router);
  require('./routes/mobile')(router, { runtime });
  require('./routes/system')(router, { config, log });
  require('./routes/sync')(router, { config });
  const server = createServer({ db, router, isSea: config.isSea, log });
  // Handy-Zugang (WLAN): wird vom Programm nach dem Start mit mobile.apply() geöffnet
  runtime.mobile = require('./services/mobile').createControl({ db, server, config, log });
  return { db, router, server, mobile: runtime.mobile };
}

module.exports = { createApp };
