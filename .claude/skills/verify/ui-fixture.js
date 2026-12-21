// Run inside /app.html served from localhost. Signs nobody in and sends nothing:
// Supabase calls are replaced by an in-memory workspace with two partners.
// It checks the screen only. The rules themselves are checked by db-check.sh.
(() => {
  if (!['localhost', '127.0.0.1'].includes(location.hostname)) throw new Error('ui-fixture: localhost only');
  const row = (id, by, amount, extra = {}) => ({
    id, org_id: 'org', created_by_user_id: by, date: '2026-12-01', amount, type: 'expense',
    status: 'pending', project: 'Test', category: 'Materials', account: 'Cash', description: id,
    receipt_path: null, approved_at: null, approved_by: null, ...extra
  });
  const db = [
    row('partner-1', 'b', 100), row('partner-2', 'b', 200), row('mine-1', 'a', 300),
    row('done-1', 'b', 400, { approved_at: '2026-12-02', approved_by: 'a' }),
    row('rejected-1', 'b', 500, { status: 'rejected' })
  ];
  const calls = [];
  const query = {
    select: () => query, eq: () => query, order: () => query,
    then: (ok, fail) => Promise.resolve({ data: db.map(r => ({ ...r })), error: null }).then(ok, fail)
  };
  supabaseClient.from = table => {
    if (table !== 'transactions') throw new Error('ui-fixture: unexpected table ' + table);
    return query;
  };
  supabaseClient.rpc = async (fn, args) => {
    calls.push([fn, args.p_tx]);
    const r = db.find(x => x.id === args.p_tx);
    if (fn === 'approve_transaction') { r.approved_at = '2026-12-21'; r.approved_by = 'a'; }
    else if (fn === 'reject_transaction') r.status = 'rejected';
    else throw new Error('ui-fixture: unexpected rpc ' + fn);
    return { data: null, error: null };
  };
  Object.assign(state, {
    user: { id: 'a', email: 'a@local.test' }, orgId: 'org', role: 'owner',
    myMembershipId: 'm-a', ownerMembershipId: 'm-a', memberMembershipId: 'm-b', membersLoaded: true
  });
  window.sbFixture = {
    calls,
    async show() {
      $('auth-screen').classList.add('hidden');
      $('main-app').classList.remove('hidden');
      await loadTransactions();
      refreshUI();
      setView('dashboard');
      return this.read();
    },
    async solo() { state.memberMembershipId = null; await loadTransactions(); refreshUI(); return this.read(); },
    read: () => ({
      cardVisible: !$('approvalCard').classList.contains('hidden'),
      count: $('approval-count').textContent,
      mineWaiting: $('approvalMineWaiting').textContent,
      list: $('approvalTxList').innerText
    })
  };
})();
