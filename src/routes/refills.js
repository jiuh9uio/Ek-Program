'use strict';
/** Nachfüllen (Housekeeping): Wünsche ansehen, anfordern, erledigen; Nachfüll-Artikel einrichten. */
const v = require('../http/validate');
const R = require('../services/refills');

module.exports = function register(router) {
  router.get('/api/refills', {}, ({ db }) => ({ items: R.items(db), ...R.list(db) }));
  router.get('/api/refills/count', {}, ({ db }) => ({ open: R.openCount(db) }));
  router.post('/api/refills', {}, ({ db, user, body }) => R.request(db, user, {
    article_id: v.id(body.article_id, 'article_id', { required: true, label: 'Artikel' }), qty: body.qty, note: v.optStr(body.note, 'note', { max: 300, label: 'Hinweis' }),
  }));
  router.post('/api/refills/:id/done', { perm: 'stock.count' }, ({ db, user, params, body }) => R.done(db, user, params.id, { qty: body.qty }));
  router.post('/api/refills/:id/cancel', { perm: 'stock.count' }, ({ db, user, params }) => R.cancel(db, user, params.id));

  router.put('/api/refill-items/:id', { perm: 'articles.manage' }, ({ db, user, params, body }) => R.setItem(db, user, Number(params.id), {
    source_id: v.id(body.source_id, 'source_id', { label: 'Quelle' }), per_source: body.per_source,
  }));
  router.delete('/api/refill-items/:id', { perm: 'articles.manage' }, ({ db, user, params }) => R.removeItem(db, user, Number(params.id)));
};
