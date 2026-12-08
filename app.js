/* BL-051 学割終了ショック＆サブスク自動更新 防衛チェッカー — vanilla JS, no external deps */
'use strict';
var STORAGE_KEY = 'bl051_subscription_shock_v1';

var Core = (function () {
  function num(v) { var n = Number(v); return isFinite(n) && n > 0 ? n : 0; }

  // 参考目安（2026年12月時点）。monthly: 通常月額 / student: 学割月額 / ios: iOSアプリ月額 / annual: 年額（無ければ0）
  var SERVICES = [
    { id: 'prime', name: 'Amazon Prime', group: 'prime', student: 300, monthly: 600, ios: 0, annual: 5900 },
    { id: 'spotify', name: 'Spotify Premium', group: 'spotify', student: 580, monthly: 1080, ios: 0, annual: 0 },
    { id: 'youtube', name: 'YouTube Premium', group: 'youtube', student: 780, monthly: 1280, ios: 1680, annual: 12800 },
    { id: 'apple', name: 'Apple Music', group: 'apple', student: 680, monthly: 1180, ios: 0, annual: 11800 },
    { id: 'adobe', name: 'Adobe Creative Cloud Pro', group: 'adobe', student: 2180, student2: 4180, monthly: 9080, ios: 0, annual: 0 },
    { id: 'chatgpt', name: '生成AI: ChatGPT Plus', group: 'ai', student: 3000, monthly: 3000, ios: 0, annual: 0 },
    { id: 'claude', name: '生成AI: Claude Pro', group: 'ai', student: 3200, monthly: 3200, ios: 0, annual: 31872 },
    { id: 'gemini', name: '生成AI: Google AI Pro', group: 'ai', student: 2900, monthly: 2900, ios: 0, annual: 28884 },
    { id: 'ms365', name: 'Microsoft 365 Personal', group: 'ms365', student: 0, monthly: 2130, ios: 0, annual: 21300 }
  ];
  // 参考値のうち推定を含むもの（年払い約17%オフを丸めた試算）
  var ESTIMATED = ['claude.annual', 'gemini.annual', 'adobe.student2'];

  function svc(id) { for (var i = 0; i < SERVICES.length; i++) if (SERVICES[i].id === id) return SERVICES[i]; return null; }

  // 現在の月額換算
  function currentMonthly(s, it) {
    var ov = num(it.override);
    if (ov > 0) return ov;
    switch (it.route) {
      case 'student': return (it.adobeYear2 && s.student2) ? s.student2 : s.student;
      case 'annual': return s.annual ? s.annual / 12 : s.monthly;
      case 'ios': return s.ios || s.monthly;
      default: return s.monthly;
    }
  }
  // 卒業後の月額換算（学割を失った後）
  function postMonthly(s, it) {
    var cur = currentMonthly(s, it);
    if (it.route === 'student') return s.monthly;
    return cur; // 学割以外は卒業しても変わらない（手入力上書き時も維持）
  }

  function calc(input) {
    var items = [], i;
    for (i = 0; i < input.items.length; i++) {
      var it = input.items[i];
      if (!it.selected) continue;
      var s = svc(it.id);
      if (!s) continue;
      var cur = currentMonthly(s, it), post = postMonthly(s, it);
      var ghost = it.usage === 'none';
      var ios = 0, annualExtra = 0;
      if (it.route === 'ios' && s.ios) {
        var web = s.annual ? 0 : s.monthly;
        ios = Math.round((cur - s.monthly) * 12);
        if (s.annual) annualExtra = Math.max(0, Math.round(s.monthly * 12 - s.annual));
        void web;
      } else if (it.route === 'monthly' && s.annual) {
        annualExtra = Math.max(0, Math.round(cur * 12 - s.annual));
      }
      var save = ghost ? Math.round(cur * 12) : ios + annualExtra;
      items.push({ id: s.id, name: s.name, group: s.group, route: it.route, usage: it.usage,
                   curMonthly: cur, postMonthly: post, curAnnual: Math.round(cur * 12), postAnnual: Math.round(post * 12),
                   ghost: ghost, iosSaving: ghost ? 0 : ios, annualSaving: ghost ? 0 : annualExtra, saving: save,
                   adobeElapsed: it.id === 'adobe' ? it.adobeElapsed : undefined });
    }
    var customs = input.customs || [];
    for (i = 0; i < customs.length; i++) {
      var c = customs[i];
      if (!c.selected || num(c.price) <= 0) { if (!c.selected || c.price === '' || c.price == null) continue; }
      var cp = num(c.price), pp = c.post !== '' && c.post != null ? num(c.post) : cp;
      var cg = c.usage === 'none';
      items.push({ id: 'custom' + i, name: c.name || ('カスタム' + (i + 1)), group: 'custom', route: 'custom', usage: c.usage,
                   curMonthly: cp, postMonthly: pp, curAnnual: Math.round(cp * 12), postAnnual: Math.round(pp * 12),
                   ghost: cg, iosSaving: 0, annualSaving: 0, saving: cg ? Math.round(cp * 12) : 0 });
    }
    var curTotal = 0, postTotal = 0, ghostSave = 0, iosSave = 0, annSave = 0;
    items.forEach(function (x) {
      curTotal += x.curAnnual; postTotal += x.postAnnual;
      if (x.ghost) ghostSave += x.curAnnual; else { iosSave += x.iosSaving; annSave += x.annualSaving; }
    });
    var shock = postTotal - curTotal;

    // トラップアラート
    var alerts = [];
    if (shock > 0) alerts.push({ id: 'shock', level: '警告', text: '学割終了ショック：卒業後に年間 +' + shock.toLocaleString('ja-JP') + '円' });
    var adobe = items.filter(function (x) { return x.id === 'adobe'; })[0];
    var adobeFee = 0;
    if (adobe) {
      var elapsed = Math.min(12, Math.max(0, Math.floor(num(adobe.adobeElapsed))));
      var remain = 12 - elapsed;
      adobeFee = Math.round(adobe.curMonthly * remain * 0.5);
      alerts.push({ id: 'adobe', level: '危険', text: 'Adobe早期解約料：残り' + remain + 'ヶ月×' + Math.round(adobe.curMonthly).toLocaleString('ja-JP') +
        '円×50%＝今解約すると約' + adobeFee.toLocaleString('ja-JP') + '円請求の可能性（更新月の解約なら0円）' });
    }
    var anyIos = items.some(function (x) { return x.route === 'ios' && x.iosSaving > 0; });
    if (anyIos) alerts.push({ id: 'ios', level: '注意', text: 'iOSアプリ経由課金は割高：Web直契約へ切替で年 ' + iosSave.toLocaleString('ja-JP') + '円削減' });
    var aiCount = items.filter(function (x) { return x.group === 'ai'; }).length;
    var overlapUni = !!input.hasUniLicense && items.some(function (x) { return x.group === 'ms365' && x.curMonthly > 0; });
    if (aiCount >= 2 || overlapUni) {
      alerts.push({ id: 'overlap', level: '注意', text: (aiCount >= 2 ? '生成AIを' + aiCount + '本同時契約：用途を整理して1本化を検討' : '') +
        (aiCount >= 2 && overlapUni ? ' ／ ' : '') + (overlapUni ? '大学ライセンスと個人課金のMicrosoft 365が重複' : '') });
    }
    alerts.push({ id: 'law', level: '案内', text: '解約は「アプリ削除」ではなくサブスク管理画面から。最終確認画面を保存。改正特商法の対象。困ったら消費者ホットライン 188' });

    return { items: items, curAnnual: curTotal, postAnnual: postTotal, shock: shock,
             savings: { ghost: ghostSave, ios: iosSave, annual: annSave, total: ghostSave + iosSave + annSave },
             alerts: alerts, adobeFee: adobeFee, curMonthly: Math.round(curTotal / 12), postMonthly: Math.round(postTotal / 12) };
  }

  function checklist(res) {
    var L = ['【解約・プラン変更チェックリスト】'];
    res.items.forEach(function (x) {
      if (x.ghost) L.push('□ ' + x.name + '：ほぼ使っていない → 解約（年 ' + x.curAnnual.toLocaleString('ja-JP') + '円削減）');
      else {
        if (x.iosSaving > 0) L.push('□ ' + x.name + '：iOSアプリ課金 → Web直契約へ切替（年 ' + x.iosSaving.toLocaleString('ja-JP') + '円削減）');
        if (x.annualSaving > 0) L.push('□ ' + x.name + '：月額 → 年額へ切替（さらに年 ' + x.annualSaving.toLocaleString('ja-JP') + '円削減）');
      }
    });
    if (res.adobeFee > 0) L.push('□ Adobe：途中解約は早期解約料の可能性。更新月まで待つか条件を公式で確認');
    L.push('□ 解約はアプリ削除ではなく、サブスク管理画面から実施する');
    L.push('□ 解約・変更後の最終確認画面をスクショ保存する');
    L.push('□ 困ったら消費者ホットライン 188 へ相談');
    L.push('※各社料金・条件は2026年12月時点の参考目安です。実際の請求額・解約条件は必ず各サービスの公式アカウント管理画面でご確認ください。');
    return L.join('\n');
  }

  return { num: num, SERVICES: SERVICES, ESTIMATED: ESTIMATED, calc: calc, checklist: checklist };
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = Core; }

if (typeof document !== 'undefined') {
  (function () {
    var $ = function (id) { return document.getElementById(id); };
    var yen = function (n) { return Math.round(n).toLocaleString('ja-JP') + '円'; };

    function buildForm() {
      var h = '';
      Core.SERVICES.forEach(function (s) {
        h += '<div class="row" data-id="' + s.id + '"><label><input type="checkbox" class="sel"> ' + s.name + ' <span class="badge">参考目安（2026年12月時点）</span></label>' +
          '<select class="route"><option value="student">学割</option><option value="monthly">通常月額</option><option value="annual">通常年額</option><option value="ios">iOSアプリ経由</option></select>' +
          '<select class="usage"><option value="often">よく使う</option><option value="some">月数回</option><option value="none">ほぼ使っていない</option></select>' +
          '<input class="override" type="number" min="0" placeholder="月額を手入力で上書き（円）">' +
          (s.id === 'adobe' ? '<input class="elapsed" type="number" min="0" max="12" placeholder="契約からの経過月数(0-12)" value="9"><label><input type="checkbox" class="y2"> 2年目料金</label>' : '') +
          '</div>';
      });
      for (var i = 0; i < 3; i++) {
        h += '<div class="row custom" data-c="' + i + '"><label><input type="checkbox" class="sel"> カスタム' + (i + 1) + '</label>' +
          '<input class="cname" placeholder="サービス名"><input class="cprice" type="number" min="0" placeholder="現在の月額（円）">' +
          '<input class="cpost" type="number" min="0" placeholder="卒業後の月額（円・任意）">' +
          '<select class="usage"><option value="often">よく使う</option><option value="some">月数回</option><option value="none">ほぼ使っていない</option></select></div>';
      }
      $('services').innerHTML = h;
    }
    function read() {
      var items = [], customs = [];
      document.querySelectorAll('#services .row:not(.custom)').forEach(function (r) {
        items.push({ id: r.dataset.id, selected: r.querySelector('.sel').checked, route: r.querySelector('.route').value,
          usage: r.querySelector('.usage').value, override: r.querySelector('.override').value,
          adobeElapsed: r.querySelector('.elapsed') ? r.querySelector('.elapsed').value : 0,
          adobeYear2: r.querySelector('.y2') ? r.querySelector('.y2').checked : false });
      });
      document.querySelectorAll('#services .row.custom').forEach(function (r) {
        customs.push({ selected: r.querySelector('.sel').checked, name: r.querySelector('.cname').value,
          price: r.querySelector('.cprice').value, post: r.querySelector('.cpost').value, usage: r.querySelector('.usage').value });
      });
      return { status: $('status').value, hasUniLicense: $('uni').checked, items: items, customs: customs };
    }
    function save() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(read())); } catch (e) { /* ignore */ } }
    function restore() {
      try {
        var s = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        if (!s) return;
        $('status').value = s.status || 'student'; $('uni').checked = !!s.hasUniLicense;
        document.querySelectorAll('#services .row:not(.custom)').forEach(function (r, i) {
          var it = s.items[i]; if (!it) return;
          r.querySelector('.sel').checked = it.selected; r.querySelector('.route').value = it.route; r.querySelector('.usage').value = it.usage;
          r.querySelector('.override').value = it.override;
          if (r.querySelector('.elapsed')) { r.querySelector('.elapsed').value = it.adobeElapsed; r.querySelector('.y2').checked = it.adobeYear2; }
        });
        document.querySelectorAll('#services .row.custom').forEach(function (r, i) {
          var c = s.customs[i]; if (!c) return;
          r.querySelector('.sel').checked = c.selected; r.querySelector('.cname').value = c.name; r.querySelector('.cprice').value = c.price;
          r.querySelector('.cpost').value = c.post; r.querySelector('.usage').value = c.usage;
        });
      } catch (e) { /* ignore */ }
    }
    function render() {
      var res = Core.calc(read());
      $('summary').innerHTML = '<table><tr><th></th><th>月額</th><th>年額</th></tr><tr><td>現在</td><td>' + yen(res.curMonthly) + '</td><td>' + yen(res.curAnnual) +
        '</td></tr><tr><td>卒業後</td><td>' + yen(res.postMonthly) + '</td><td>' + yen(res.postAnnual) + '</td></tr></table>' +
        '<p class="' + (res.shock > 0 ? 'warn' : '') + '">学割終了ショック差額：' + (res.shock >= 0 ? '+' : '') + yen(res.shock) + '／年</p>' +
        '<p class="ok">年間削減ポテンシャル：<strong>' + yen(res.savings.total) + '</strong>（幽霊解約 ' + yen(res.savings.ghost) + '／iOS→Web ' + yen(res.savings.ios) + '／年額切替 ' + yen(res.savings.annual) + '）</p>';
      $('alerts').innerHTML = res.alerts.map(function (a) { return '<p class="alert ' + a.id + '">[' + a.level + '] ' + a.text + '</p>'; }).join('');
      $('checklist').textContent = Core.checklist(res);
      save();
    }
    document.addEventListener('DOMContentLoaded', function () {
      buildForm(); restore();
      document.addEventListener('input', render); document.addEventListener('change', render);
      $('copy').addEventListener('click', function () {
        if (navigator.clipboard) navigator.clipboard.writeText($('checklist').textContent).then(function () { $('copy').textContent = 'コピーしました'; });
      });
      $('reset').addEventListener('click', function () { try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ } location.reload(); });
      render();
    });
  })();
}
