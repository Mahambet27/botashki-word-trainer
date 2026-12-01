/* C1 is isolated from the original trainers and their progress keys. */
(() => {
  const words = window.C1_WORDS;
  const byId = new Map(words.map(word => [word.id, word]));
  let learned = new Set();
  let topic = 'ALL', query = '', mode = 'order', position = 0, deck = [];
  const key = () => 'botashki:c1:v1:guest';
  const group = word => [word.topic, word.subtopic].filter(Boolean).join(' / ');
  const select = $('c1Topic');
  select.add(new Option('Все темы', 'ALL'));
  for (const name of new Set(words.map(group))) select.add(new Option(name, name));

  function save() {
    if (!key()) return;
    try {
      localStorage.setItem(key(), JSON.stringify({ learned: [...learned], topic, query, mode, current: deck[position]?.id }));
      $('c1SaveStatus').textContent = 'Прогресс сохранён в этом браузере.';
    } catch {
      $('c1SaveStatus').textContent = 'Не удалось сохранить прогресс. Проверь доступ к хранилищу браузера.';
    }
  }

  function load() {
    let saved = {};
    try {
      let stored = localStorage.getItem(key());
      if (stored === null) {
        // Preserve the last signed-in user's progress when switching to public courses.
        const previousUser = JSON.parse(localStorage.getItem('botashkiUser') || 'null');
        const previousId = previousUser?.id || previousUser?.phone;
        const previous = previousId && localStorage.getItem(`botashki:c1:v1:${previousId}`);
        if (previous) {
          JSON.parse(previous);
          localStorage.setItem(key(), previous);
          stored = previous;
        }
      }
      saved = JSON.parse(stored || '{}') || {};
    } catch { /* Start clean if storage is damaged. */ }
    learned = new Set(Array.isArray(saved.learned) ? saved.learned.filter(id => byId.has(id)) : []);
    topic = [...select.options].some(option => option.value === saved.topic) ? saved.topic : 'ALL';
    query = typeof saved.query === 'string' ? saved.query : '';
    mode = saved.mode === 'random' ? 'random' : 'order';
    select.value = topic;
    $('c1Search').value = query;
    $('c1ListBox').classList.add('hidden');
    $('c1ListToggle').setAttribute('aria-expanded', 'false');
    rebuild(saved.current);
    $('c1SaveStatus').textContent = 'Прогресс сохраняется в этом браузере без регистрации.';
  }

  function rebuild(current) {
    const search = query.trim().toLocaleLowerCase();
    deck = words.filter(word => (topic === 'ALL' || group(word) === topic) &&
      [word.word, word.meaning, word.russian, word.explanation, word.example, group(word)]
        .some(value => value.toLocaleLowerCase().includes(search)));
    if (mode === 'random') {
      // Fisher–Yates: one visit per word in a random pass; Back retraces that pass.
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
    }
    position = Math.max(0, deck.findIndex(word => word.id === current));
    $('c1WordSelect').replaceChildren(...deck.map((word, i) => new Option(`${i + 1}. ${word.word} — ${group(word)}`, String(i))));
    renderList();
    render();
  }

  function flip(open) {
    $('c1Card').classList.toggle('open', open);
    $('c1Card').setAttribute('aria-pressed', String(open));
    $('c1Front').setAttribute('aria-hidden', String(open));
    $('c1Back').setAttribute('aria-hidden', String(!open));
  }

  function render() {
    const word = deck[position];
    flip(false);
    $('c1Word').textContent = word?.word || 'Ничего не найдено';
    $('c1BackWord').textContent = word?.word || '';
    $('c1Unit').textContent = word ? group(word) : 'Попробуй другой запрос или тему';
    for (const field of ['meaning', 'russian', 'explanation', 'example']) $('c1-' + field).textContent = word?.[field] || '';
    $('c1Current').textContent = word ? position + 1 : 0;
    $('c1Total').textContent = deck.length;
    const count = deck.filter(item => learned.has(item.id)).length;
    $('c1LearnedCount').textContent = count;
    $('c1Overall').textContent = `Всего выучено: ${learned.size} из ${words.length}`;
    $('c1Progress').style.width = `${deck.length ? count / deck.length * 100 : 0}%`;
    $('c1Learned').textContent = learned.has(word?.id) ? 'Уже выучила ✓' : 'Выучила';
    $('c1Learned').setAttribute('aria-pressed', String(learned.has(word?.id)));
    for (const id of ['c1Prev', 'c1Next', 'c1Learned', 'c1WordSelect']) $(id).disabled = !word;
    $('c1Card').setAttribute('aria-disabled', String(!word));
    $('c1WordSelect').value = String(position);
    document.querySelectorAll('[data-c1-mode]').forEach(button => {
      const active = button.dataset.c1Mode === mode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function renderList() {
    const list = $('c1List');
    list.replaceChildren();
    if (!deck.length) { list.textContent = 'Ничего не найдено.'; return; }
    deck.forEach((word, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'c1-list-item';
      const title = document.createElement('strong');
      title.textContent = `${learned.has(word.id) ? '✓ ' : ''}${word.word}`;
      const translation = document.createElement('span');
      translation.textContent = word.russian;
      const unit = document.createElement('small');
      unit.textContent = group(word);
      button.append(title, translation, unit);
      button.addEventListener('click', () => {
        position = i;
        render(); save();
        $('c1Card').focus();
      });
      list.append(button);
    });
  }

  $('c1Open').addEventListener('click', () => { load(); showScreen('c1Screen'); });
  window.addEventListener('botashki:user-changed', load);
  window.addEventListener('storage', event => { if (event.key === key()) load(); });
  select.addEventListener('change', () => { topic = select.value; rebuild(); save(); });
  $('c1Search').addEventListener('input', () => { query = $('c1Search').value; rebuild(); save(); });
  $('c1WordSelect').addEventListener('change', () => { position = Number($('c1WordSelect').value); render(); save(); });
  document.querySelectorAll('[data-c1-mode]').forEach(button => button.addEventListener('click', () => {
    const current = deck[position]?.id;
    mode = button.dataset.c1Mode; rebuild(current); save();
  }));
  $('c1Card').addEventListener('click', () => { if (deck.length) flip(!$('c1Card').classList.contains('open')); });
  $('c1Card').addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); $('c1Card').click(); }
  });
  for (const [id, delta] of [['c1Prev', -1], ['c1Next', 1]]) $(id).addEventListener('click', () => {
    if (!deck.length) return;
    position = (position + delta + deck.length) % deck.length; render(); save();
  });
  $('c1Learned').addEventListener('click', () => {
    const word = deck[position];
    if (!word) return;
    if (learned.has(word.id)) learned.delete(word.id); else learned.add(word.id);
    render(); renderList(); save();
  });
  $('c1ListToggle').addEventListener('click', () => {
    const hidden = $('c1ListBox').classList.toggle('hidden');
    $('c1ListToggle').setAttribute('aria-expanded', String(!hidden));
  });
  load();
})();
