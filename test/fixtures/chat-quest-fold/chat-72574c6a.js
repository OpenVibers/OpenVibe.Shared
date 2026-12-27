// OpenVibe.Chat public/web/chat.js at 72574c6a (#1192), lines 1756-1798, verbatim: reads data-ov-achievement-id, else the old key.
    function questKey(title, rewards, url) {
      return JSON.stringify([String(title || '').slice(0, 200), rewards.slice(0, 8).map(function (r) { return String(r).slice(0, 160); }), String(url || '')]);
    }
    function questHref(u) { try { return new URL(String(u)).href; } catch (e) { return ''; } }
    function questItemKey(a) { return questKey(a && a.title, a && Array.isArray(a.rewards) ? a.rewards : [], a && questHref(a.url)); }
    function questRowKey(row) {
      var b = row.querySelector('.ovfd-achievement-info > b'), link = row.querySelector('.ovfd-achievement-try');
      var li = row.querySelectorAll('.ovfd-achievement-rewards > li'), rewards = [];
      for (var j = 0; j < li.length; j++) rewards.push(li[j].textContent);
      return questKey(b && b.textContent, rewards, link && link.getAttribute('href'));
    }
    function applyQuestCard(m) {
      var prior = feed.querySelector('[data-id="' + Number(m.id) + '"]');
      var next = m.metadata && m.metadata.card;
      if (!prior || !next || !Array.isArray(next.achievements)) return;
      // A card only grows (quest-notice.js appends), so its length orders Chat's copies. A fold that waited in the
      // replay, or was broadcast behind a later one, may be older than the copy this row was given: it must not shrink it.
      var host = prior.querySelector('[data-ov-achievement-card]');
      var given = null;
      try { given = host && JSON.parse(host.getAttribute('data-ov-achievement-card')); } catch (e) { given = null; }
      if (given && Array.isArray(given.achievements) && given.achievements.length >= next.achievements.length) return;
      // By identity: a copy that lacks a completion the row was given is not a later fold of it.
      var has = {};
      next.achievements.forEach(function (a) { if (a && a.id) has[a.id] = true; });
      if (given && Array.isArray(given.achievements) && given.achievements.some(function (a) { return !(a && a.id && has[a.id]); })) return;
      var card = host && host.querySelector('.ovfd-post');
      if (!card) { prior.replaceWith(globalItem(m)); return; }
      // Once drawn, Shared also grows the card itself (its event stream, Network's read), so it can show more than Chat
      // gave it, and ov-achievement-data replaces its list. Send only a copy that has every row on screen and more.
      var want = {};
      next.achievements.forEach(function (a) { var k = questItemKey(a); want[k] = (want[k] || 0) + 1; });
      var rows = card.querySelectorAll('.ovfd-achievement-item');
      if (rows.length >= next.achievements.length) return;
      for (var i = 0; i < rows.length; i++) {
        var id = rows[i].getAttribute('data-ov-achievement-id');
        if (id) { if (!has[id]) return; continue; }
        var k = questRowKey(rows[i]);
        if (!want[k]) return;   // Shared shows a completion this copy lacks: Chat's later fold has it
        want[k] -= 1;
      }
      host.setAttribute('data-ov-achievement-card', JSON.stringify(next));
      card.dispatchEvent(new CustomEvent('ov-achievement-data', { detail: next }));
    }
