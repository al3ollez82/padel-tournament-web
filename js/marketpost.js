/*
 * v26cf: Padel Community Marketplace, phase 4: posting, editing and My Marketplace (pages in js/market.js call in here).
 *   #/market/new[?kind=SALE|FREE|WANTED|LOST|FOUND]   Post an ad: choose the kind, accept the community guidelines once, fill the form
 *                                                     for that kind, add up to 4 pictures (made smaller in the browser), see similar
 *                                                     listings before sending. Every ad waits for an organizer.
 *   #/market/edit/<id>                                edit your own listing; on a published one the text waits for approval while
 *                                                     price, location and contact number change at once (the server decides)
 *   #/market/mine[?tab=...]                           My Marketplace: tabs by status, and the owner's actions (edit, resubmit,
 *                                                     pause, reactivate, mark sold / given away / fulfilled / recovered / returned,
 *                                                     renew, withdraw an edit, delete)
 * The server (supabase/functions/api/market) checks everything again: pictures by their bytes, at most 4, every field.
 */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, esc = UI.esc, A = UI.acts, F = UI.forms, C = UI.changes, H = UI.mkHost;
  var BASE = '#/market', MAX_SIDE = 1600, MAX_BYTES = 2 * 1024 * 1024, TARGET = 1.8 * 1024 * 1024;
  var st = fresh();
  function fresh() { return { uid: '', post: null, edit: {}, busy: '', confirm: '' }; }
  function same() { H.same(); if (st.uid !== H.uid()) { st = fresh(); st.uid = H.uid(); } }
  function newKey() { return 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
  function loading() { return '<div class="loading" role="status">Loading…</div>'; }
  function back(href, label) { return '<a class="muted small" href="' + href + '">← ' + esc(label) + '</a>'; }
  function opt(v, label, cur) { return '<option value="' + esc(v) + '"' + (String(cur == null ? '' : cur) === String(v) ? ' selected' : '') + '>' + esc(label) + '</option>'; }

  var KINDS = [
    { key: 'SALE', label: 'For Sale', hint: 'Sell padel gear to the community' },
    { key: 'FREE', label: 'Free', hint: 'Give something away for free' },
    { key: 'WANTED', label: 'Looking For', hint: 'Ask for something you need' },
    { key: 'LOST', label: 'Lost', hint: 'You lost something at the courts' },
    { key: 'FOUND', label: 'Found', hint: 'You found something that is not yours' }
  ];
  var DONE_LABEL = { SALE: 'Mark as sold', FREE: 'Mark as given away', WANTED: 'Mark as fulfilled', LOST: 'Mark as recovered', FOUND: 'Mark as returned' };
  UI.marketDoneLabel = DONE_LABEL;
  var TITLE_LABEL = { SALE: 'Title', FREE: 'Title', WANTED: 'What are you looking for?', LOST: 'What did you lose?', FOUND: 'What did you find?' };
  var TITLE_HINT = { SALE: 'e.g. Bullpadel Vertex 04 racket', FREE: 'e.g. Box of used padel balls', WANTED: 'e.g. Padel shoes size 43', LOST: 'e.g. Black Adidas padel bag', FOUND: 'e.g. Car key with blue keyring' };

  // ------------------------------------------------------------ pictures: made smaller in the browser (the server checks again)
  /** A picture file -> a JPEG data URL, at most 1600 px on its longest side and under 2 MB. */
  function compress(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || '')) return reject(new Error('That file is not a picture. Use a JPG, PNG or WebP photo.'));
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, MAX_SIDE / Math.max(w, h));
          var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
          var g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          var q = 0.85, data = c.toDataURL('image/jpeg', q);
          while (bytesOf(data) > TARGET && q > 0.4) { q -= 0.1; data = c.toDataURL('image/jpeg', q); }
          URL.revokeObjectURL(url);
          if (bytesOf(data) > MAX_BYTES) return reject(new Error('That picture is too large even after making it smaller.'));
          resolve(data);
        } catch (e) { URL.revokeObjectURL(url); reject(new Error('That picture could not be read.')); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('That picture could not be opened. Use a JPG, PNG or WebP photo.')); };
      img.src = url;
    });
  }
  function bytesOf(dataUrl) { var i = String(dataUrl).indexOf(','); return Math.floor((String(dataUrl).length - i - 1) * 3 / 4); }
  UI.marketBytesOf = bytesOf;

  // ------------------------------------------------------------ the form
  /** The fields a kind shows (the server's validate() decides what is required). */
  function fieldsFor(kind) {
    var lf = kind === 'LOST' || kind === 'FOUND';
    return {
      category: !lf, categoryRequired: kind === 'SALE', condition: !lf, price: kind === 'SALE' || kind === 'WANTED', priceRequired: kind === 'SALE',
      descriptionRequired: kind !== 'FOUND', lf: lf, privateDetails: kind === 'FOUND', assisted: kind === 'FOUND'
    };
  }
  UI.marketFieldsFor = fieldsFor;
  function errOf(errors, name) { var e = (errors || {})[name]; return e ? '<span class="field-err" role="alert">' + esc(e) + '</span>' : ''; }
  function field(name, label, input, errors, hint) {
    return '<label class="field' + ((errors || {})[name] ? ' bad' : '') + '"><span>' + esc(label) + '</span>' + input + (hint ? '<small class="muted">' + esc(hint) + '</small>' : '') + errOf(errors, name) + '</label>';
  }
  function today() { var d = new Date(Date.now() + 4 * 3600000); return d.toISOString().slice(0, 10); }
  function form(kind, v, errors, meta, o) {
    var f = fieldsFor(kind), cats = (meta.categories || []).filter(function (c) { return c.active !== false || c.id === v.categoryId; }), locs = (meta.locations || []).filter(function (c) { return c.active !== false || c.id === v.locationId; });
    var regOk = meta.registeredPhoneUsable, mode = v.contactMode || (regOk ? 'REGISTERED' : 'OTHER');
    var html = '';
    html += field('title', TITLE_LABEL[kind], '<input class="input" name="title" maxlength="80" required value="' + esc(v.title || '') + '" placeholder="' + esc(TITLE_HINT[kind]) + '" data-change="mk-title">', errors);
    html += st.dup && st.dup.list && st.dup.list.length && st.dup.title === (v.title || '') ? dupBox(st.dup.list) : '';
    var row = '';
    if (f.category) row += field('categoryId', 'Category' + (f.categoryRequired ? '' : ' (optional)'), '<select class="input" name="categoryId"' + (f.categoryRequired ? ' required' : '') + '>' + opt('', f.categoryRequired ? 'Choose a category' : 'No category', v.categoryId) + cats.map(function (c) { return opt(c.id, c.name, v.categoryId); }).join('') + '</select>', errors);
    if (f.condition) row += field('condition', kind === 'WANTED' ? 'Condition wanted (optional)' : 'Condition', '<select class="input" name="condition">' + opt('', kind === 'WANTED' ? 'Any condition' : 'Not stated', v.condition) + (meta.conditions || []).map(function (c) { return opt(c.key, c.label, v.condition); }).join('') + '</select>', errors);
    if (f.price) row += field('price', kind === 'SALE' ? 'Price (AED)' : 'Budget (AED, optional)', '<input class="input" name="price" type="number" inputmode="decimal" min="0" max="100000" step="0.01"' + (f.priceRequired ? ' required' : '') + ' value="' + esc(v.price == null ? '' : v.price) + '">', errors);
    if (kind === 'FREE') row += '<div class="field"><span>Price</span><div class="input ro"><b class="mk-price free">FREE</b></div></div>';
    if (f.lf) {
      row += field('eventDate', kind === 'LOST' ? 'Date lost' : 'Date found', '<input class="input" name="eventDate" type="date" max="' + today() + '" value="' + esc(v.eventDate || '') + '">', errors);
      row += field('place', kind === 'LOST' ? 'Where you lost it' : 'Where you found it', '<input class="input" name="place" maxlength="120" value="' + esc(v.place || '') + '" placeholder="e.g. Court 2, the clubhouse bench">', errors);
    }
    html += row ? '<div class="form-grid">' + row + '</div>' : '';
    html += field('description', 'Description' + (f.descriptionRequired ? '' : ' (optional)'), '<textarea class="input" name="description" rows="5" maxlength="2000"' + (f.descriptionRequired ? ' required' : '') + ' placeholder="' + esc(kind === 'SALE' ? 'Brand, model, how long you used it, what is included' : kind === 'LOST' ? 'What it looks like, what was inside, anything that helps' : kind === 'FOUND' ? 'A short public description. Keep identifying details private (below).' : 'Tell the community the details') + '">' + esc(v.description || '') + '</textarea>', errors);
    if (f.lf) html += field('extra', kind === 'LOST' ? 'Identifying details (optional)' : 'Public hints (optional)', '<textarea class="input" name="extra" rows="2" maxlength="1000">' + esc(v.extra || '') + '</textarea>', errors, kind === 'LOST' ? 'Colours, stickers, brand: shown to everyone.' : 'Shown to everyone. Do not publish names, cards or numbers found inside.');
    if (f.privateDetails) html += field('privateDetails', 'Private details (only you and the organizers see this)', '<textarea class="input" name="privateDetails" rows="2" maxlength="1000">' + esc(v.privateDetails || '') + '</textarea>', errors, 'e.g. what is inside, a name tag. Ask the owner to describe it before you hand it over.');
    html += '<div class="form-grid">' + field('locationId', f.lf ? 'Area (optional)' : 'Pick-up location (optional)', '<select class="input" name="locationId">' + opt('', 'Not stated', v.locationId) + locs.map(function (c) { return opt(c.id, c.name, v.locationId); }).join('') + '</select>', errors) +
      field('locationText', 'Location details (optional)', '<input class="input" name="locationText" maxlength="80" value="' + esc(v.locationText || '') + '" placeholder="e.g. Building 5 lobby">', errors) + '</div>';
    // contact
    var assisted = f.assisted && meta.assistedReturn;
    html += '<fieldset class="mk-contact-set"><legend>WhatsApp contact</legend><p class="muted small">Players tap "Contact via WhatsApp". Your number is never shown on the marketplace.</p>' +
      (assisted ? '<label class="mk-radio"><input type="checkbox" name="assisted" value="true"' + (v.assisted ? ' checked' : '') + '><span>Return it through an organizer: the owner contacts the organizers, not me</span></label>' : '') +
      '<div class="mk-contact-own"' + (assisted && v.assisted ? ' hidden' : '') + '>' +
      (regOk ? '<label class="mk-radio"><input type="radio" name="contactMode" value="REGISTERED"' + (mode === 'REGISTERED' ? ' checked' : '') + '><span>My registered phone number</span></label>' : '<p class="small muted">Your registered phone number cannot be used for WhatsApp, so enter one below.</p>') +
      '<label class="mk-radio"><input type="radio" name="contactMode" value="OTHER"' + (mode === 'OTHER' || !regOk ? ' checked' : '') + '><span>Another number for this listing</span></label>' +
      '<div class="mk-phone">' + field('contactPhone', 'WhatsApp number', '<input class="input" name="contactPhone" type="tel" inputmode="tel" autocomplete="tel" maxlength="30" value="' + esc(v.contactPhone || '') + '" placeholder="+971 50 123 4567">', errors) + '</div>' +
      '</div>' + errOf(errors, 'assisted') + '</fieldset>';
    html += o.pictures;
    return html;
  }
  function dupBox(list) {
    return '<div class="banner warn mk-dup" role="status"><b>Similar listings already exist.</b> Please check they are not the same item:<ul>' + list.map(function (x) {
      return '<li><a href="' + BASE + '/l/' + encodeURIComponent(x.id) + '" target="_blank" rel="noopener">' + esc(x.title) + '</a> <span class="muted small">(' + esc(H.KIND_TEXT[x.kind] || x.kind) + (x.mine ? ', yours' : '') + ')</span></li>';
    }).join('') + '</ul>You can still post if yours is different.</div>';
  }
  function guidelinesBox(meta) {
    var lines = String(meta.guidelines || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    var bullets = lines.filter(function (x) { return x.charAt(0) === '-'; }), text = lines.filter(function (x) { return x.charAt(0) !== '-'; });
    return '<form class="card stack mk-guidelines" data-form="mkGuidelines"><h2>Community guidelines</h2>' + text.slice(0, 1).map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('') +
      (bullets.length ? '<ul>' + bullets.map(function (x) { return '<li>' + esc(x.replace(/^-\s*/, '')) + '</li>'; }).join('') + '</ul>' : '') + text.slice(1).map(function (x) { return '<p class="muted">' + esc(x) + '</p>'; }).join('') +
      '<label class="mk-radio"><input type="checkbox" name="agree" value="1" required><span>I have read the guidelines and will follow them.</span></label><div><button class="btn gold" type="submit">Accept and continue</button></div></form>';
  }
  function kindPicker() {
    return '<div class="mk-kinds">' + KINDS.map(function (k) {
      return '<a class="mk-kind ' + H.KIND_CLS[k.key] + '" href="' + BASE + '/new?kind=' + k.key + '"><span class="mk-sec-ic">' + H.ico(H.KIND_ICON[k.key], 22) + '</span><b>' + esc(k.label) + '</b><span class="muted small">' + esc(k.hint) + '</span></a>';
    }).join('') + '</div>';
  }
  function errorsMap(r) { var m = {}; ((r && r.errors) || []).forEach(function (e) { if (!m[e.field]) m[e.field] = e.message; }); return m; }
  function topError(r, map) { return r && r.error && !Object.keys(map).length ? '<div class="banner bad" role="alert">' + esc(r.error) + '</div>' : (Object.keys(map).length ? '<div class="banner bad" role="alert">Please fix the highlighted fields.</div>' : ''); }

  // ------------------------------------------------------------ Post an ad
  function newPictures(p, meta) {
    var max = (meta.limits && meta.limits.maxImages) || 4, n = p.images.length;
    return '<fieldset class="mk-pics-set"><legend>Pictures (up to ' + max + ')</legend><div class="mk-pics">' + p.images.map(function (im, i) {
      return '<div class="mk-pic-edit"><img src="' + esc(UI.safeImg(im)) + '" alt="Picture ' + (i + 1) + '">' + (i === 0 ? '<span class="mk-pic-main">Main</span>' : '<button type="button" class="mk-pic-btn" data-act="mk-new-main" data-i="' + i + '">Make main</button>') +
        '<button type="button" class="mk-pic-x" data-act="mk-new-drop" data-i="' + i + '" aria-label="Remove picture ' + (i + 1) + '">&times;</button></div>';
    }).join('') + (n < max ? '<label class="mk-pic-add' + (st.busy === 'pics' ? ' busy' : '') + '">' + H.ico('img', 26) + '<span>' + (st.busy === 'pics' ? 'Preparing…' : 'Add pictures') + '</span><input type="file" accept="image/jpeg,image/png,image/webp,image/*" multiple data-change="mk-new-pics" class="sr"></label>' : '') + '</div>' +
      '<small class="muted">The first picture is the one shown on the card. Pictures are made smaller before upload.</small>' + errOf(p.errors, 'images') + '</fieldset>';
  }
  function createPage() {
    same();
    var meta = H.meta(), kind = String((UI.route.query.kind || '')).toUpperCase();
    var head = back(BASE, 'Marketplace') + '<h1>Post an ad</h1>';
    if (!meta) return '<div class="stack mk">' + head + loading() + '</div>';
    if (!meta.can || !meta.can.post) return '<div class="stack mk">' + head + UI.empty('You cannot post right now', meta.enabled === false ? 'The marketplace is closed for now.' : 'Posting is switched off for your account. Please ask an organizer.') + '</div>';
    if (!meta.guidelinesAccepted) return '<div class="stack mk">' + head + guidelinesBox(meta) + '</div>';
    if (!H.KIND_CLS[kind]) return '<div class="stack mk">' + head + '<p class="muted">What would you like to post?</p>' + kindPicker() + '</div>';
    if (!st.post || st.post.kind !== kind) st.post = { kind: kind, key: newKey(), values: {}, images: [], errors: {}, result: null };
    var p = st.post;
    return '<div class="stack mk">' + head + '<div class="row wrap">' + H.kindBadge(kind) + '<a class="small" href="' + BASE + '/new">Change</a></div>' +
      '<p class="muted small">An organizer checks every ad before it appears. ' + (kind === 'LOST' || kind === 'FOUND' ? 'Lost & Found ads stay up for ' + ((meta.limits && meta.limits.lfExpiryDays) || 60) + ' days.' : 'Ads stay up for ' + ((meta.limits && meta.limits.expiryDays) || 30) + ' days and can be renewed.') + '</p>' +
      topError(p.result, p.errors) +
      '<form class="card stack mk-form" data-form="mkCreate" data-input="mk-draft" novalidate>' + form(kind, p.values, p.errors, meta, { pictures: newPictures(p, meta) }) +
      '<div class="row wrap mk-form-actions"><button class="btn gold" type="submit"' + (st.busy === 'save' ? ' disabled' : '') + '>' + (st.busy === 'save' ? 'Sending…' : 'Submit for approval') + '</button><a class="btn ghost" href="' + BASE + '">Cancel</a></div></form></div>';
  }
  /** The form's values (FormData keeps only one value per name; the radio and checkbox are read directly). */
  function readForm(form) {
    var v = {};
    ['title', 'categoryId', 'condition', 'price', 'eventDate', 'place', 'description', 'extra', 'privateDetails', 'locationId', 'locationText', 'contactPhone'].forEach(function (k) { var el = form.elements[k]; if (el) v[k] = el.value; });
    var m = form.querySelector('input[name=contactMode]:checked'); if (m) v.contactMode = m.value;
    var a = form.querySelector('input[name=assisted]'); if (a) v.assisted = a.checked;
    return v;
  }
  UI.marketReadForm = readForm;
  /** What the server gets: only the fields this kind uses. */
  function payload(kind, v) {
    var f = fieldsFor(kind), o = { kind: kind, title: v.title || '', description: v.description || '', locationId: v.locationId || '', locationText: v.locationText || '', contactMode: v.assisted ? 'REGISTERED' : (v.contactMode || 'REGISTERED'), contactPhone: v.contactMode === 'OTHER' && !v.assisted ? (v.contactPhone || '') : '' };
    if (f.category) o.categoryId = v.categoryId || '';
    if (f.condition) o.condition = v.condition || '';
    if (f.price) o.price = v.price == null ? '' : String(v.price);
    if (f.lf) { o.eventDate = v.eventDate || ''; o.place = v.place || ''; o.extra = v.extra || ''; }
    if (f.privateDetails) o.privateDetails = v.privateDetails || '';
    if (f.assisted) o.assisted = !!v.assisted;
    return o;
  }
  UI.marketPayload = payload;
  UI.inputs['mk-draft'] = function (formEl) {
    var target = UI.route.parts[1] === 'edit' ? st.edit[decodeURIComponent(UI.route.parts[2] || '')] : st.post;
    if (!target) return;
    target.values = readForm(formEl);
    var own = formEl.querySelector('.mk-contact-own'); if (own) own.hidden = !!target.values.assisted;
  };
  C['mk-title'] = function (el) {
    var t = String(el.value || '').trim(), ex = UI.route.parts[1] === 'edit' ? decodeURIComponent(UI.route.parts[2] || '') : '';
    if (t.length < 3) { st.dup = null; return; }
    H.call('market/duplicates', { title: t, excludeId: ex }).then(function (r) {
      st.dup = r && r.ok ? { title: t, list: r.similar || [] } : null;
      var f = document.querySelector('.mk-form'); if (f && f.elements.title && f.elements.title.value.trim() === t) UI.render(true);
    });
  };
  C['mk-new-pics'] = function (el) {
    var p = st.post; if (!p) return;
    var files = Array.prototype.slice.call(el.files || []), room = 4 - p.images.length;
    if (files.length > room) UI.toast('A listing has at most 4 pictures. Only the first ' + room + ' were added.', true);
    files = files.slice(0, Math.max(0, room));
    if (!files.length) return;
    st.busy = 'pics'; UI.render(true);
    files.reduce(function (pr, file) {
      return pr.then(function () { return compress(file).then(function (d) { if (p.images.length < 4) p.images.push(d); }, function (e) { UI.toast(e.message, true); }); });
    }, Promise.resolve()).then(function () { st.busy = ''; delete p.errors.images; UI.render(true); });
  };
  A['mk-new-drop'] = function (el) { var p = st.post; if (p) { p.images.splice(Number(el.dataset.i), 1); UI.render(true); } };
  A['mk-new-main'] = function (el) { var p = st.post; if (p) { var i = Number(el.dataset.i), x = p.images.splice(i, 1)[0]; p.images.unshift(x); UI.render(true); } };
  F.mkGuidelines = function (form, d) {
    if (!d.agree) { UI.toast('Tick the box to accept the guidelines.', true); return; }
    return H.call('market/guidelines/accept').then(function (r) {
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not save.', true); return; }
      var m = H.meta(); if (m) m.guidelinesAccepted = true; UI.render(true);
    });
  };
  F.mkCreate = function (form) {
    var p = st.post; if (!p || st.busy) return;
    p.values = readForm(form);
    st.busy = 'save'; UI.render(true);
    return H.call('market/create', { fields: payload(p.kind, p.values), images: p.images, key: p.key }).then(function (r) {
      st.busy = '';
      if (!r || !r.ok) {
        p.result = r || { error: 'Could not send the ad.' }; p.errors = errorsMap(r);
        if (r && r.needGuidelines) { var m = H.meta(); if (m) m.guidelinesAccepted = false; }
        UI.render(true); window.scrollTo(0, 0); return;
      }
      H.put(r.listing); st.post = null; st.dup = null;
      UI.toast((r.duplicate ? 'Already sent. ' : 'Thank you! ') + 'Your ad is waiting for an organizer’s approval.');
      if (r.imageErrors && r.imageErrors.length) UI.toast(r.imageErrors[0] + ' You can add pictures again from My Marketplace.', true);
      UI.go(BASE + '/l/' + encodeURIComponent(r.listing.id));
    });
  };

  // ------------------------------------------------------------ edit
  /** The form values of a listing as the owner sees it (with a waiting edit on top: the payload uses the database column names). */
  function valuesOf(l) {
    var v = { title: l.title, description: l.description, categoryId: l.categoryId, condition: l.condition, price: l.price == null ? '' : l.price, locationId: l.locationId, locationText: l.locationText,
      contactMode: l.contactMode === 'ORGANIZER' ? 'REGISTERED' : l.contactMode, contactPhone: l.contactPhone, assisted: l.contactMode === 'ORGANIZER' || !!(l.lf && l.lf.assisted),
      eventDate: l.lf ? l.lf.date : '', place: l.lf ? l.lf.place : '', extra: l.lf ? l.lf.extra : '', privateDetails: l.privateDetails || '' };
    var r = l.revision && l.revision.payload;
    if (r) {
      var map = { title: 'title', description: 'description', category_id: 'categoryId', condition: 'condition', event_date: 'eventDate', place: 'place', extra: 'extra', private_details: 'privateDetails' };
      Object.keys(map).forEach(function (k) { if (r[k] !== undefined) v[map[k]] = r[k] == null ? '' : r[k]; });
    }
    return v;
  }
  UI.marketValuesOf = valuesOf;
  function editPictures(l, meta) {
    var imgs = l.images || [], live = ['PUBLISHED', 'PAUSED'].indexOf(l.status) >= 0, shown = imgs.filter(function (i) { return i.state !== 'REMOVING'; });
    var max = (meta.limits && meta.limits.maxImages) || 4;
    return '<fieldset class="mk-pics-set"><legend>Pictures (up to ' + max + ')</legend><div class="mk-pics">' + imgs.map(function (im, i) {
      var tag = im.state === 'PENDING' ? '<span class="mk-pic-tag">Waiting for approval</span>' : im.state === 'REMOVING' ? '<span class="mk-pic-tag bad">Removed when approved</span>' : '';
      return '<div class="mk-pic-edit' + (im.state === 'REMOVING' ? ' removing' : '') + '"><img src="' + esc(UI.safeImg(im.url)) + '" alt="Picture ' + (i + 1) + '">' + tag +
        (im.primary ? '<span class="mk-pic-main">Main</span>' : (im.state === 'LIVE' || (!live && im.state !== 'REMOVING') ? '<button type="button" class="mk-pic-btn" data-act="mk-img-primary" data-id="' + esc(l.id) + '" data-img="' + esc(im.id) + '">Make main</button>' : '')) +
        (im.state !== 'REMOVING' ? '<button type="button" class="mk-pic-x" data-act="mk-img-remove" data-id="' + esc(l.id) + '" data-img="' + esc(im.id) + '" aria-label="Remove picture ' + (i + 1) + '">&times;</button>' : '') + '</div>';
    }).join('') + (shown.length < max ? '<label class="mk-pic-add' + (st.busy === 'pics' ? ' busy' : '') + '">' + H.ico('img', 26) + '<span>' + (st.busy === 'pics' ? 'Uploading…' : 'Add pictures') + '</span><input type="file" accept="image/jpeg,image/png,image/webp,image/*" multiple data-change="mk-edit-pics" data-id="' + esc(l.id) + '" class="sr"></label>' : '') + '</div>' +
      (live ? '<small class="muted">New and removed pictures wait for an organizer; players see the current ones until then.</small>' : '<small class="muted">Pictures are saved straight away.</small>') + '</fieldset>';
  }
  function editPage(id) {
    same();
    var meta = H.meta(), l = H.one(id), head = back(BASE + '/mine', 'My Marketplace') + '<h1>Edit listing</h1>';
    if (!meta || !l) return '<div class="stack mk">' + head + loading() + '</div>';
    if (l.error || !l.mine) return '<div class="stack mk">' + head + UI.empty('Listing not found', 'You can only edit your own listings.', '<a class="btn" href="' + BASE + '/mine">My Marketplace</a>') + '</div>';
    if ((l.actions || []).indexOf('edit') < 0) return '<div class="stack mk">' + head + UI.empty('This listing can no longer be edited', 'Completed, suspended or removed listings cannot be changed.', '<a class="btn" href="' + BASE + '/l/' + encodeURIComponent(l.id) + '">Open the listing</a>') + '</div>';
    var e = st.edit[id];
    if (!e || e.version !== l.version) e = st.edit[id] = { version: l.version, values: valuesOf(l), errors: {}, result: null };
    var live = ['PUBLISHED', 'PAUSED'].indexOf(l.status) >= 0;
    var note = live ? UI.banner('This listing is live. Changes to the title, description, category, condition or Lost & Found details wait for an organizer; players see the current version until then. Price, location and contact number change at once.', 'gold') :
      ['CHANGES', 'REJECTED'].indexOf(l.status) >= 0 ? UI.banner('Fix what the organizer asked for, then press "Save and resubmit" to send it to the organizers again.', 'warn') : '';
    var reason = l.reason && ['CHANGES', 'REJECTED'].indexOf(l.status) >= 0 ? '<div class="banner ' + (l.status === 'CHANGES' ? 'warn' : 'bad') + '"><b>Organizer note:</b> ' + esc(l.reason) + '</div>' : '';
    return '<div class="stack mk">' + head + '<div class="row wrap">' + H.kindBadge(l.kind) + UI.pill(l.statusLabel || l.status) + '</div>' + reason + note + topError(e.result, e.errors) +
      '<form class="card stack mk-form" data-form="mkSave" data-id="' + esc(l.id) + '" data-input="mk-draft" novalidate>' + form(l.kind, e.values, e.errors, meta, { pictures: editPictures(l, meta) }) +
      '<div class="row wrap mk-form-actions"><button class="btn gold" type="submit"' + (st.busy === 'save' ? ' disabled' : '') + '>' + (st.busy === 'save' ? 'Saving…' : 'Save changes') + '</button>' +
      ((l.actions || []).indexOf('resubmit') >= 0 ? '<button class="btn" type="submit" name="go" value="resubmit">Save and resubmit</button>' : '') +
      '<a class="btn ghost" href="' + BASE + '/l/' + encodeURIComponent(l.id) + '">Cancel</a></div></form></div>';
  }
  F.mkSave = function (form, d) {
    var id = form.dataset.id, e = st.edit[id], l = H.one(id); if (!e || !l || st.busy) return;
    e.values = readForm(form);
    st.busy = 'save'; UI.render(true);
    return H.call('market/update', { id: id, version: l.version, fields: payload(l.kind, e.values) }).then(function (r) {
      if (!r || !r.ok) {
        st.busy = ''; e.result = r || { error: 'Could not save.' }; e.errors = errorsMap(r);
        if (r && r.conflict) { H.drop(id); delete st.edit[id]; H.one(id, true); }
        UI.render(true); window.scrollTo(0, 0); return;
      }
      H.put(r.listing); delete st.edit[id];
      var go = function () { st.busy = ''; UI.toast(r.needsApproval ? 'Saved. Your changes wait for an organizer.' : 'Saved.'); UI.go(BASE + '/l/' + encodeURIComponent(id)); };
      if (d._submitter !== 'resubmit') return go();
      return H.call('market/status', { id: id, op: 'resubmit', version: r.listing.version }).then(function (x) {
        if (x && x.ok) { H.put(x.listing); st.busy = ''; UI.toast('Sent to the organizers again.'); UI.go(BASE + '/l/' + encodeURIComponent(id)); }
        else { st.busy = ''; UI.toast((x && x.error) || 'Saved, but could not resubmit.', true); UI.go(BASE + '/l/' + encodeURIComponent(id)); }
      });
    });
  };
  C['mk-edit-pics'] = function (el) {
    var id = el.dataset.id, l = H.one(id); if (!l || l.error) return;
    var have = (l.images || []).filter(function (i) { return i.state !== 'REMOVING'; }).length, files = Array.prototype.slice.call(el.files || []), room = 4 - have;
    if (files.length > room) UI.toast('A listing has at most 4 pictures. Only the first ' + room + ' were added.', true);
    files = files.slice(0, Math.max(0, room));
    if (!files.length) return;
    st.busy = 'pics'; UI.render(true);
    files.reduce(function (pr, file) {
      return pr.then(function () {
        return compress(file).then(function (data) {
          return H.call('market/image/add', { id: id, data: data }).then(function (r) { if (r && r.ok) H.put(r.listing); else UI.toast((r && r.error) || 'A picture could not be saved.', true); });
        }, function (e) { UI.toast(e.message, true); });
      });
    }, Promise.resolve()).then(function () { st.busy = ''; var e = st.edit[id], n = H.one(id); if (e && n) e.version = n.version; UI.render(true); });
  };
  A['mk-img-remove'] = function (el) {
    if (!window.confirm('Remove this picture?')) return;
    H.call('market/image/remove', { id: el.dataset.id, imageId: el.dataset.img }).then(function (r) { if (r && r.ok) { H.put(r.listing); var e = st.edit[el.dataset.id]; if (e) e.version = r.listing.version; } else UI.toast((r && r.error) || 'Could not remove the picture.', true); UI.render(true); });
  };
  A['mk-img-primary'] = function (el) {
    H.call('market/image/primary', { id: el.dataset.id, imageId: el.dataset.img }).then(function (r) { if (r && r.ok) H.put(r.listing); else UI.toast((r && r.error) || 'Could not change the main picture.', true); UI.render(true); });
  };

  // ------------------------------------------------------------ the owner's actions (My Marketplace and the details page)
  var OP_LABEL = { resubmit: 'Resubmit for approval', pause: 'Pause', reactivate: 'Reactivate', renew: 'Renew', withdrawEdit: 'Withdraw my edit', delete: 'Delete' };
  var OP_CONFIRM = { delete: 'Delete this listing? It disappears from the marketplace and from My Marketplace.', withdrawEdit: 'Withdraw your waiting edit? The approved version stays.' };
  function actionButtons(l, where) {
    var a = l.actions || [];
    if (!a.length) return '';
    var b = [];
    if (a.indexOf('edit') >= 0) b.push('<a class="btn ghost small" href="' + BASE + '/edit/' + encodeURIComponent(l.id) + '">Edit</a>');
    if (a.indexOf('complete') >= 0) b.push('<button type="button" class="btn small" data-act="mk-op" data-op="complete" data-id="' + esc(l.id) + '" data-version="' + esc(l.version) + '">' + esc(DONE_LABEL[l.kind] || 'Mark as completed') + '</button>');
    ['resubmit', 'renew', 'pause', 'reactivate', 'withdrawEdit'].forEach(function (op) { if (a.indexOf(op) >= 0) b.push('<button type="button" class="btn ' + (op === 'resubmit' || op === 'renew' ? '' : 'ghost ') + 'small" data-act="mk-op" data-op="' + op + '" data-id="' + esc(l.id) + '" data-version="' + esc(l.version) + '">' + esc(OP_LABEL[op]) + '</button>'); });
    if (a.indexOf('delete') >= 0) b.push('<button type="button" class="btn danger small" data-act="mk-op" data-op="delete" data-id="' + esc(l.id) + '" data-version="' + esc(l.version) + '">Delete</button>');
    return '<div class="row wrap mk-acts' + (where === 'detail' ? ' detail' : '') + '">' + b.join('') + '</div>';
  }
  A['mk-op'] = function (el) {
    var id = el.dataset.id, op = el.dataset.op;
    var l = H.one(id), kind = l && !l.error ? l.kind : '';
    var ask = op === 'complete' ? (DONE_LABEL[kind] || 'Mark as completed') + '? The listing closes and players can no longer contact you.' : OP_CONFIRM[op];
    if (ask && !window.confirm(ask)) return;
    if (st.busy) return;
    st.busy = 'op'; el.disabled = true;
    H.call('market/status', { id: id, op: op, version: el.dataset.version }).then(function (r) {
      st.busy = '';
      if (!r || !r.ok) { UI.toast((r && r.error) || 'That did not work.', true); if (r && r.conflict) H.drop(id); UI.render(true); return; }
      if (r.deleted) { H.drop(id); UI.toast('Deleted.'); if (UI.route.parts[1] === 'l') UI.go(BASE + '/mine'); else UI.render(true); return; }
      H.put(r.listing);
      UI.toast({ resubmit: 'Sent to the organizers again.', renew: 'Sent for approval again.', pause: 'Paused. Players no longer see it.', reactivate: 'Live again.', complete: 'Marked. Thank you!', withdrawEdit: 'Edit withdrawn.' }[op] || 'Done.');
      UI.render(true);
    });
  };

  // ------------------------------------------------------------ My Marketplace
  var TABS = [
    ['ALL', 'All'], ['PENDING', 'Pending'], ['PUBLISHED', 'Published'], ['CHANGES', 'Changes requested'], ['REJECTED', 'Rejected'], ['PAUSED', 'Paused'],
    ['EXPIRED', 'Expired'], ['SOLD', 'Sold'], ['GIVEN', 'Given away'], ['FULFILLED', 'Fulfilled'], ['LF_RESOLVED', 'Lost & Found resolved'], ['SUSPENDED', 'Suspended'], ['REMOVED', 'Removed']
  ];
  UI.marketMineTabs = TABS;
  var mineCache = null, mineLoading = false;
  function loadMine(force) {
    same();
    if ((mineCache && !force && mineCache.uid === st.uid && !H.mineStale()) || mineLoading) return mineCache;
    mineLoading = true;
    H.call('market/mine').then(function (r) { mineLoading = false; mineCache = r && r.ok ? r : { error: (r && r.error) || 'Could not load your listings.' }; mineCache.uid = st.uid; H.mineFresh(); H.rerender(); });
    return mineCache;
  }
  function mineRow(l) {
    var cls = { PUBLISHED: 'ok', PENDING: 'warn', CHANGES: 'warn', REJECTED: 'bad', SUSPENDED: 'bad', REMOVED: 'bad' }[l.status] || '';
    var stats = l.status === 'PUBLISHED' || l.status === 'PAUSED' || l.status === 'COMPLETED' ? '<span class="muted small">' + (l.views || 0) + ' view' + (l.views === 1 ? '' : 's') + ' · ' + (l.contacts || 0) + ' contact' + (l.contacts === 1 ? '' : 's') + (l.expiresAt && l.status === 'PUBLISHED' ? ' · ends ' + esc(H.shortDay(l.expiresAt)) : '') + '</span>' : '';
    return '<article class="card mk-mine">' + '<a class="mk-mine-pic" href="' + BASE + '/l/' + encodeURIComponent(l.id) + '" aria-label="Open ' + esc(l.title) + '">' + H.picture(l, 'mk-pic') + '</a>' +
      '<div class="mk-mine-body"><div class="row wrap">' + H.kindBadge(l.kind) + UI.pill(l.status === 'COMPLETED' ? (l.outcomeLabel || 'Completed') : (l.statusLabel || l.status), cls) + (l.revision ? UI.pill('Edit waiting for approval', 'warn') : '') + '</div>' +
      '<a class="mk-mine-title" href="' + BASE + '/l/' + encodeURIComponent(l.id) + '"><b>' + esc(l.title) + '</b></a><span class="mk-price ' + (H.KIND_CLS[l.kind] || '') + '">' + esc(H.priceLine(l)) + '</span>' + stats +
      (l.reason && ['CHANGES', 'REJECTED', 'SUSPENDED', 'REMOVED'].indexOf(l.status) >= 0 ? '<div class="banner ' + (l.status === 'CHANGES' ? 'warn' : 'bad') + ' small"><b>Organizer note:</b> ' + esc(l.reason) + '</div>' : '') +
      actionButtons(l, 'mine') + '</div></article>';
  }
  function minePage() {
    var r = loadMine(), meta = H.meta(), tab = String(UI.route.query.tab || 'ALL').toUpperCase();
    var head = back(BASE, 'Marketplace') + '<div class="row between wrap"><h1>My Marketplace</h1>' + (meta && meta.can && meta.can.post ? '<a class="btn gold" href="' + BASE + '/new">+ POST AN AD</a>' : '') + '</div>';
    if (!r) return '<div class="stack mk">' + head + loading() + '</div>';
    if (r.error) return '<div class="stack mk">' + head + '<div class="banner bad" role="alert">' + esc(r.error) + '</div></div>';
    var items = r.items || [], counts = r.counts || {};
    var tabs = TABS.filter(function (t) { return t[0] === 'ALL' || t[0] === 'PENDING' || t[0] === 'PUBLISHED' || counts[t[0]] || t[0] === tab; });
    var list = tab === 'ALL' ? items : items.filter(function (l) { return l.tab === tab; });
    var bar = '<nav class="seg mk-tabs" role="tablist" aria-label="My listings by status">' + tabs.map(function (t) {
      var n = t[0] === 'ALL' ? items.length : (counts[t[0]] || 0);
      return '<a role="tab" href="' + BASE + '/mine' + (t[0] === 'ALL' ? '' : '?tab=' + t[0]) + '" aria-selected="' + (tab === t[0]) + '">' + esc(t[1]) + ' <span class="mk-tab-n">' + n + '</span></a>';
    }).join('') + '</nav>';
    var empty = items.length ? UI.empty('Nothing here', 'No listings with this status.') : UI.empty('No listings yet', 'Your ads, requests and lost or found items appear here.', meta && meta.can && meta.can.post ? '<a class="btn gold" href="' + BASE + '/new">+ POST AN AD</a>' : '');
    return '<div class="stack mk">' + head + bar + (list.length ? '<div class="stack-s">' + list.map(mineRow).join('') + '</div>' : empty) + '</div>';
  }

  UI.mkPost = {
    create: createPage, edit: editPage, mine: minePage, actions: actionButtons,
    reset: function () { st = fresh(); mineCache = null; }
  };
})();
