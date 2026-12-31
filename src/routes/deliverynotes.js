'use strict';
/** Lieferscheine (z. B. Bierfässer: neu erhalten / Leergut zurück). */
const D = require('../services/deliverynotes');

module.exports = function register(router) {
  router.get('/api/delivery-notes', {}, ({ db }) => D.list(db));
  router.get('/api/delivery-notes/template', {}, ({ db }) => D.template(db));
  router.get('/api/delivery-notes/:id', {}, ({ db, params }) => D.get(db, Number(params.id)));
  router.post('/api/delivery-notes', { perm: ['list.create', 'goods.receive'] }, ({ db, user, body }) => D.save(db, user, null, body));
  router.put('/api/delivery-notes/:id', { perm: ['list.create', 'goods.receive'] }, ({ db, user, body, params }) => D.save(db, user, Number(params.id), body));
  router.delete('/api/delivery-notes/:id', { perm: ['list.create', 'goods.receive'] }, ({ db, user, params }) => D.remove(db, user, Number(params.id)));
  router.post('/api/delivery-notes/:id/print', { perm: 'print' }, ({ db, user, body, params }) => D.print(db, user, Number(params.id), body.printer_id));
};
