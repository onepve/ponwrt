// SPDX-License-Identifier: GPL-3.0-or-later
//
// The page the dashboard's Tailscale tile links to. Read-only: it shows
// what tailscaled reports, through the vantage.tile.tailnet service
// (its detail method), and writes nothing. Every string the service
// sends becomes a text node, never markup.

'use strict';
'require view';
'require rpc';
'require ui';

var callDetail = rpc.declare({
	object: 'vantage.tile.tailnet',
	method: 'detail',
	expect: { '': {} }
});

var EMPTY = { state: 'off', note: '', nodes: [] };

// 自动刷新间隔。这个页面是纯读状态，看一眼就走，
// 不需要用户手动点：底部原来挂着一整行「刷新」大按钮，
// 手机上白白吃掉一条可视区域，正文被挤下去一大截。
var AUTO_MS = 30000;

// state, as the service names it, as the page words it
var STATES = {
	ok:   [ '正常',   'cbi-button-positive' ],
	warn: [ '注意',   'cbi-button-action'   ],
	off:  [ '未运行', 'cbi-button-negative' ]
};

function txt(s) {
	return (s == null) ? '' : String(s);
}

// an ISO stamp as the page shows it: date and time, in local time
function stamp(s) {
	if (!s)
		return '—';

	var t = new Date(s);

	if (isNaN(t.getTime()))
		return '—';

	function p(n) { return (n < 10 ? '0' : '') + n; }

	return t.getFullYear() + '-' + p(t.getMonth() + 1) + '-' + p(t.getDate()) +
		' ' + p(t.getHours()) + ':' + p(t.getMinutes());
}

// drop the empty slots, so a row that has nothing to show leaves no gap
function rows(list) {
	return list.filter(function(n) { return n != null && n !== '' && n !== false; });
}

return view.extend({
	data: EMPTY,

	fetch: function() {
		var self = this;

		return callDetail().then(function(d) {
			self.data = (d && typeof d === 'object') ? d : EMPTY;
			return self.data;
		}).catch(function() {
			self.data = { state: 'off', note: '读不到 Tailscale 的状态，服务可能未运行。', nodes: [] };
			return self.data;
		});
	},

	load: function() {
		return this.fetch();
	},

	// 一行：左标签，右值
	line: function(label, value, cls) {
		return E('div', { 'class': 'cbi-value' }, [
			E('label', { 'class': 'cbi-value-title' }, label),
			E('div', { 'class': 'cbi-value-field' }, [
				E('span', { 'class': cls || '' }, value)
			])
		]);
	},

	section: function(title, children) {
		return E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, title),
			E('div', { 'class': 'cbi-section-node' }, rows(children))
		]);
	},

	summary: function(d) {
		var st = STATES[d.state] || STATES.off;

		return this.section('本机', [
			this.line('状态', E('span', { 'class': 'label ' + st[1] }, st[0])),
			this.line('设备名', txt(d.host) || '—'),
			this.line('Tailscale IPv4', txt(d.ipv4) || '—'),
			this.line('Tailscale IPv6', txt(d.ipv6) || '—'),
			this.line('在线设备', txt(d.online ?? 0) + ' / ' + txt(d.total ?? 0)),
			this.line('DERP 区域', txt(d.relay) || '—'),
			this.line('出口节点', txt(d.exit) || '未使用'),
			this.line('子网路由', txt(d.served) || '无'),
			this.line('后端状态', txt(d.backend) || '—'),
			d.warnings ? this.line('健康告警', d.warnings + ' 条') : null,
			d.note ? this.line('说明', txt(d.note)) : null
		]);
	},

	// 设备表：本机第一，之后在线的按名字，再之后离线的。
	// 六列在窄屏放不下，IPv6 折到设备名下面做次要行，省一列。
	devices: function(d) {
		var list = Array.isArray(d.nodes) ? d.nodes : [];

		if (!list.length)
			return this.section('设备', [ E('p', {}, '没有读到任何设备。') ]);

		var body = list.map(function(n) {
			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td', 'style': 'min-width:0' }, [
					E('div', { 'style': 'white-space:nowrap' }, [
						E('strong', {}, txt(n.name) || '—'),
						n.self ? E('span', { 'style': 'white-space:nowrap;margin-left:6px;font-size:11px;opacity:.7' }, '本机') : null
					]),
					n.ipv6 ? E('div', {
						'style': 'white-space:nowrap;font-family:monospace;font-size:11px;opacity:.65;margin-top:2px'
					}, txt(n.ipv6)) : null
				]),
				E('td', { 'class': 'td', 'style': 'white-space:nowrap;font-family:monospace;font-size:12px' }, txt(n.ipv4) || '—'),
				E('td', { 'class': 'td' }, txt(n.os) || '—'),
				E('td', { 'class': 'td', 'style': 'white-space:nowrap' }, E('span', {
					'style': 'white-space:nowrap;color:' + (n.online ? '#2e7d32' : '#9e9e9e')
				}, n.online ? '在线' : '离线')),
				E('td', { 'class': 'td', 'style': 'white-space:nowrap;font-size:12px' }, n.online ? '—' : stamp(n.last_seen))
			]);
		});

		return this.section('设备（' + list.length + ' 台）', [
			E('table', { 'class': 'table', 'style': 'width:100%' }, [
				E('thead', {}, [
					E('tr', { 'class': 'tr table-titles' }, [
						E('th', { 'class': 'th' }, '设备 / IPv6'),
						E('th', { 'class': 'th' }, 'IPv4'),
						E('th', { 'class': 'th' }, '系统'),
						E('th', { 'class': 'th' }, '状态'),
						E('th', { 'class': 'th' }, '最后在线')
					])
				]),
				E('tbody', {}, body)
			])
		]);
	},

	// 标题行单独放在外面，不参与重绘 —— 否则每次自动刷新都会把
	// 右上角的刷新入口和它旁边的提示条一起重建，提示会闪。
	renderBody: function(d) {
		return [
			E('div', { 'class': 'cbi-map-descr' },
				'本机所在的 Tailscale 网络（tailnet）。只读：这里不改任何设置。' +
				'每 ' + Math.round(AUTO_MS / 1000) + ' 秒自动刷新。'),
			this.summary(d),
			this.devices(d)
		];
	},

	render: function() {
		var self = this;

		// 正文容器：自动刷新只重绘它，标题行与提示条在它外面
		var box = E('div', { 'class': 'cbi-map' });

		function draw() {
			while (box.firstChild)
				box.removeChild(box.firstChild);

			self.renderBody(self.data || EMPTY).forEach(function(n) { box.appendChild(n); });
		}

		// 标题行右侧的轻提示：只显示一行字，几秒后自己淡出，不带「关闭」按钮。
		var tip = E('span', {
			'style': 'font-size:12px;opacity:0;transition:opacity .25s'
		}, '');
		var tipTimer = null;

		function note(text, kind) {
			tip.textContent = text;
			tip.style.color = (kind === 'error') ? '#c62828' : '#2e7d32';
			tip.style.opacity = '1';

			if (tipTimer)
				clearTimeout(tipTimer);

			// 停留时长按字数算，不能写死。
			// 3 秒来看短的「已刷新」够，但「刷新失败，读不到 Tailscale 的状态。」
			// 有 23 个字，折合 7.7 字/秒，眼睛刚扫到一半就淡出了。
			// 中文正常阅读约 4 字/秒，按每字 250ms 再加 1.5 秒起步余量，
			// 3 秒为下限（短句不要一闪而过），15 秒封顶（长句也别糊住页面）。
			var ms = Math.min(15000, Math.max(3000, Math.round(text.length * 250 + 1500)));
			tipTimer = setTimeout(function() {
				tip.style.opacity = '0';
				tipTimer = null;
			}, ms);
		}

		var busy = false;

		// 手动刷新入口：跟着标题走，一小颗，不占整行。
		// 之所以还留着它，是因为网络刚接上时需要立刻看到结果，
		// 等 30 秒太磨人；平时靠自动刷新，这颗基本不会去点。
		var reload = E('button', {
			'class': 'btn cbi-button',
			'style': 'padding:1px 10px;font-size:12px;line-height:1.8;min-height:0;height:auto;opacity:.8;white-space:nowrap',
			'title': '立即刷新（平时每 ' + Math.round(AUTO_MS / 1000) + ' 秒自动刷新）',
			'click': ui.createHandlerFn(this, function() { return refresh(true); })
		}, '刷新');

		function refresh(manual) {
			if (busy)
				return Promise.resolve();

			busy = true;
			reload.disabled = true;

			return self.fetch().then(function(d) {
				draw();
				if (manual)
					note('已刷新', 'success');
			}).catch(function() {
				if (manual)
					note('刷新失败，读不到 Tailscale 的状态。', 'error');
			}).then(function() {
				busy = false;
				reload.disabled = false;
			});
		}

		var head = E('div', {
			'style': 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:nowrap'
		}, [
			E('h2', { 'style': 'margin:0;flex:1 1 auto;min-width:0' }, 'Tailscale'),
			E('div', { 'style': 'display:flex;align-items:center;gap:8px;flex:0 0 auto' }, [ tip, reload ])
		]);

		draw();

		// 自动刷新：切到后台就停手，页面被换掉（节点脱离文档）就自毁，
		// 免得人已经走了还在每 30 秒起一次 rpc。
		var timer = setInterval(function() {
			if (!box.isConnected) {
				clearInterval(timer);
				return;
			}

			if (document.hidden)
				return;

			refresh(false);
		}, AUTO_MS);

		return E('div', {}, [ head, box ]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
