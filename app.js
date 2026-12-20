'use strict';
/* PYTHON ACADEMY COMMUNITY: semua operasi Supabase.
   Isi CONFIG dari Supabase > Settings > API Keys (atau tombol Connect).
   Pakai kunci PUBLISHABLE (sb_publishable_...) atau kunci anon lama (publik, aman karena dilindungi RLS).
   JANGAN PERNAH memasukkan secret key (sb_secret_...) atau service_role ke file ini. */
(() => {
  const CONFIG = { url: 'https://nhjsyglzcukpkkoesglh.supabase.co', anonKey: 'sb_publishable_NXD-0puJLVcbNoHjaaNhWg_8hrByLQ5' };
  let db = null, me = null;
  const K = { configured: !!(CONFIG.url && CONFIG.anonKey), onEvent: () => {} };
  const ok = r => { if (r.error) throw new Error(r.error.message); return r.data; };
  const clean = (s, max, min = 1) => {
    s = String(s ?? '').trim();
    if (s.length < min || s.length > max) throw new Error(`Isi harus ${min}–${max} karakter.`);
    return s;
  };

  K.me = () => me?.id;
  K.init = async () => {
    if (!K.configured) throw new Error('Supabase belum dikonfigurasi di app.js.');
    if (db) return me;
    if (!window.supabase) await new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js';
      s.onload = res; s.onerror = () => rej(new Error('Gagal memuat Supabase. Periksa internet.'));
      document.head.appendChild(s);
    });
    db = window.supabase.createClient(CONFIG.url, CONFIG.anonKey);
    let { data: { session } } = await db.auth.getSession();
    if (!session) session = ok(await db.auth.signInAnonymously()).session;
    me = session.user;
    db.channel('akademi')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'private_messages' }, p => K.onEvent({ type: 'pm', row: p.new }))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages' }, p => K.onEvent({ type: 'gm', row: p.new }))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'study_discussions' }, p => K.onEvent({ type: 'disc', row: p.new }))
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'private_messages' }, p => K.onEvent({ type: 'del', table: 'private_messages', id: p.old.id }))
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'group_messages' }, p => K.onEvent({ type: 'del', table: 'group_messages', id: p.old.id }))
      .subscribe();
    return me;
  };

  // Profil
  K.profile = async (id = me.id) => ok(await db.from('profiles').select('id,name').eq('id', id).single());
  K.setName = async n => ok(await db.from('profiles').update({ name: clean(n, 30, 2) }).eq('id', me.id).select().single());
  K.users = async () => ok(await db.from('profiles').select('id,name').neq('id', me.id).order('name').limit(200));

  // Chat pribadi
  K.conversations = async () => {
    const rows = ok(await db.from('private_messages').select('*').or(`sender_id.eq.${me.id},receiver_id.eq.${me.id}`).order('created_at', { ascending: false }).limit(300));
    const map = new Map();
    for (const r of rows) {
      const pid = r.sender_id === me.id ? r.receiver_id : r.sender_id;
      const c = map.get(pid) || { id: pid, last: r.body, t: r.created_at, unread: 0 };
      if (r.receiver_id === me.id && !r.read_at) c.unread++;
      map.set(pid, c);
    }
    const ids = [...map.keys()];
    if (!ids.length) return [];
    const names = ok(await db.from('profiles').select('id,name').in('id', ids));
    return names.map(n => ({ ...map.get(n.id), name: n.name }));
  };
  K.thread = async pid => {
    const rows = ok(await db.from('private_messages').select('*')
      .or(`and(sender_id.eq.${me.id},receiver_id.eq.${pid}),and(sender_id.eq.${pid},receiver_id.eq.${me.id})`)
      .order('created_at').limit(200));
    await db.from('private_messages').update({ read_at: new Date().toISOString() }).eq('receiver_id', me.id).eq('sender_id', pid).is('read_at', null);
    return rows;
  };
  K.markRead = id => db.from('private_messages').update({ read_at: new Date().toISOString() }).eq('id', id);
  K.send = async (pid, body, reply) => ok(await db.from('private_messages').insert({ sender_id: me.id, receiver_id: pid, body: clean(body, 2000), reply_to: reply || null }).select().single());
  K.delPM = async id => ok(await db.from('private_messages').delete().eq('id', id));

  // Grup
  K.myGroups = async () => ok(await db.from('group_members').select('role,groups(id,name,description,is_public)').eq('user_id', me.id)).map(r => ({ ...r.groups, role: r.role }));
  K.publicGroups = async () => {
    const mine = (await K.myGroups()).map(g => g.id);
    return ok(await db.from('groups').select('id,name,description').eq('is_public', true).order('created_at', { ascending: false }).limit(50)).filter(g => !mine.includes(g.id));
  };
  K.createGroup = async (name, description, isPublic) => ok(await db.from('groups').insert({ name: clean(name, 50, 2), description: String(description || '').slice(0, 300), is_public: !!isPublic, owner_id: me.id }).select().single());
  K.join = async gid => ok(await db.from('group_members').insert({ group_id: gid, user_id: me.id, role: 'member' }));
  K.leave = async gid => ok(await db.from('group_members').delete().eq('group_id', gid).eq('user_id', me.id));
  K.members = async gid => ok(await db.from('group_members').select('user_id,role,profiles(name)').eq('group_id', gid).order('joined_at'));
  K.addMember = async (gid, uid) => ok(await db.from('group_members').insert({ group_id: gid, user_id: uid, role: 'member' }));
  K.kick = async (gid, uid) => ok(await db.from('group_members').delete().eq('group_id', gid).eq('user_id', uid));
  K.removeGroup = async gid => ok(await db.from('groups').delete().eq('id', gid));
  K.gthread = async gid => ok(await db.from('group_messages').select('*,profiles(name)').eq('group_id', gid).order('created_at').limit(200));
  K.gsend = async (gid, body, reply) => ok(await db.from('group_messages').insert({ group_id: gid, sender_id: me.id, body: clean(body, 2000), reply_to: reply || null }).select('*,profiles(name)').single());
  K.gdel = async id => ok(await db.from('group_messages').delete().eq('id', id));

  // Indikator mengetik (Realtime Broadcast, tidak disimpan di database)
  K.room = (key, onType) => {
    const ch = db.channel('ketik:' + key, { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'ketik' }, p => {
      const x = p.payload;
      if (x && typeof x.name === 'string' && x.uid !== me.id) onType({ name: x.name.slice(0, 30) });
    }).subscribe();
    let last = 0;
    return {
      ping(name) { const n = Date.now(); if (n - last < 2000) return; last = n; ch.send({ type: 'broadcast', event: 'ketik', payload: { uid: me.id, name: String(name || 'Seseorang').slice(0, 30) } }); },
      close() { db.removeChannel(ch); }
    };
  };

  // Belajar bareng
  K.discussions = async m => {
    let q = db.from('study_discussions').select('*,profiles(name)').is('parent_id', null);
    if (m) q = q.like('title', `#m:${m}|%`);
    return ok(await q.order('created_at', { ascending: false }).limit(50));
  };
  K.dthread = async id => ok(await db.from('study_discussions').select('*,profiles(name)').or(`id.eq.${id},parent_id.eq.${id}`).order('created_at'));
  K.post = async (title, body, code, parent, materi) => ok(await db.from('study_discussions').insert({
    author_id: me.id, parent_id: parent || null,
    title: parent ? null : (materi ? `#m:${materi}|${clean(title, 100)}` : clean(title, 120)),
    body: clean(body, 4000), code: String(code || '').slice(0, 8000) || null
  }).select('*,profiles(name)').single());
  K.ddel = async id => ok(await db.from('study_discussions').delete().eq('id', id));

  window.Komunitas = K;
})();
