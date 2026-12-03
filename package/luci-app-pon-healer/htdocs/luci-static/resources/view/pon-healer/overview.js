// SPDX-License-Identifier: GPL-2.0-only
'use strict';
'require view';
'require poll';
'require fs';
'require uci';
'require ui';

return view.extend({


	// ---- 轻提示：右上角浮出，不挡屏、不带按钮、5~10 秒自己消失 ----
	//
	// 结果类提示（保存好、已下发、已删除、失败原因）一律走这里，
	// 不打断操作、不用点确认。需要用户拍板的事（重启、删除、清空）
	// 仍然先用 ui.showModal 二次确认，那是另一回事。
	//
	// 停留时长按字数算：中文正常阅读约 4 字/秒，
	// 每字 250ms 再加 1.5 秒起步，5 秒为下限、10 秒封顶。
	_notifySeq: 0,
	notify: function(text, type) {
		var s = String(text || '');
		var ms = Math.min(10000, Math.max(5000, Math.round(s.length * 250 + 1500)));

		var color = '#2e7d32';
		if (type === 'error') color = '#c62828';
		else if (type === 'warning' || type === 'warn') color = '#ef6c00';

		var id = 'ph-tip-' + (++this._notifySeq);
		var tip = E('div', {
			'id': id,
			'role': 'status',
			'aria-live': 'polite',
			'style': 'position:fixed;top:14px;right:16px;z-index:9999;max-width:min(460px,72vw);' +
				'padding:10px 16px;border-radius:8px;font-size:13px;line-height:1.55;' +
				'white-space:pre-line;' +
				'color:' + color + ';background:var(--background-color-high,#fff);' +
				'border:1px solid ' + color + ';box-shadow:0 4px 14px rgba(0,0,0,.16);' +
				'opacity:0;transition:opacity .25s,top .2s;pointer-events:none;word-break:break-word'
		}, s);

		document.body.appendChild(tip);

		// 连续操作会连着出好几条，按顺序往下排，别叠在一起互相遮
		this._stack = (this._stack || []).filter(function(t) { return t.parentNode; });
		this._stack.push(tip);
		this._relayout();

		requestAnimationFrame(function() { tip.style.opacity = '1'; });

		var self_ = this;
		window.setTimeout(function() {
			tip.style.opacity = '0';
			window.setTimeout(function() {
				if (tip.parentNode) tip.parentNode.removeChild(tip);
				self_._relayout();
			}, 300);
		}, ms);

		return tip;
	},

	// 把还在显示的提示从上往下依次排开
	_relayout: function() {
		var list = (this._stack || []).filter(function(t) { return t.parentNode; });
		var y = 14;
		for (var i = 0; i < list.length; i++) {
			list[i].style.top = y + 'px';
			y += (list[i].offsetHeight || 40) + 8;
		}
		this._stack = list;
	},

	load: function() {
		return uci.load('pon-healer');
	},

	// 取守护运行时状态
	fetchStatus: function() {
		return fs.exec_direct('/usr/libexec/pon-healer-rpcd', ['status'], 'json')
			.catch(function() { return {}; });
	},

	fetchLogs: function(kind) {
		return fs.exec_direct('/usr/libexec/pon-healer-rpcd', ['logs', kind, '300'], 'json')
			.catch(function() { return { lines: [] }; });
	},

	// 守护参数（实时读配置，避免界面与实际脱节）
	fetchParams: function() {
		return fs.exec_direct('/usr/libexec/pon-healer-rpcd', ['params'], 'json')
			.catch(function() { return {}; });
	},

	// 取通知通道配置（地址含 token 一起下发，界面上原样显示，方便核对和修改）
	fetchNotify: function() {
		return fs.exec_direct('/usr/libexec/pon-healer-rpcd', ['notify_get'], 'json')
			.catch(function() { return {}; });
	},

	// 清空元素子节点（LuCI 的 E() 包装对象没有可用的 content setter）
	clearNode: function(node) {
		while (node && node.firstChild)
			node.removeChild(node.firstChild);
		return node;
	},

	// 一行状态卡
	card: function(label, value, sub, tone) {
		var color = '#666';
		if (tone === 'ok') color = '#2e7d32';
		if (tone === 'warn') color = '#ef6c00';
		if (tone === 'bad') color = '#c62828';

		return E('div', {
			'style': 'flex:1 1 0;min-width:150px;padding:14px 16px;border-radius:10px;' +
				'background:var(--background-color-medium,#f5f5f5);border:1px solid rgba(128,128,128,.18)'
		}, [
			E('div', { 'style': 'font-size:12px;opacity:.65;margin-bottom:6px' }, label),
			E('div', { 'style': 'font-size:19px;font-weight:600;color:' + color + ';line-height:1.2' }, value),
			sub ? E('div', { 'style': 'font-size:11px;opacity:.55;margin-top:5px' }, sub) : ''
		]);
	},

	// 日志面板
	logPanel: function(title, kind, hint) {
		var self = this;
		var box = E('pre', {
			'id': 'phlog-' + kind,
			'style': 'height:220px;overflow:auto;margin:0;padding:12px 14px;border-radius:8px;' +
				'background:rgba(0,0,0,.28);color:#cfe8cf;font-size:11.5px;line-height:1.55;' +
				'white-space:pre-wrap;word-break:break-all;font-family:ui-monospace,Menlo,Consolas,monospace'
		}, '加载中…');

		this.refreshLog(kind, box);

		var btnClear = E('button', {
			'type': 'button',
			'class': 'cbi-button cbi-button-reset',
			'style': 'flex:0 0 auto;padding:0 12px;font-size:12px;line-height:26px;cursor:pointer',
			'title': '清空该日志的全部内容',
			'click': function() {
				ui.showModal(_('清空日志'), [
					E('p', {}, _('将清空「%s」的全部内容，此操作不可撤销。').format(title)),
					E('div', { 'class': 'right' }, [
						E('button', { 'class': 'btn', 'click': ui.hideModal }, _('取消')),
						' ',
						E('button', {
							'class': 'cbi-button cbi-button-negative',
							'click': function() {
								ui.hideModal();
								fs.exec('/usr/libexec/pon-healer-rpcd', ['logs_clear', kind])
									.then(function() {
										self.refreshLog(kind, box);
										self.notify('「' + title + '」已清空', 'success');
									})
									.catch(function(e) {
										self.notify('清空失败：' + e, 'error');
									});
							}
						}, _('确定清空'))
					])
				]);
			}
		}, _('清空'));

		return E('div', { 'style': 'margin-top:18px' }, [
			E('div', {
				'style': 'display:flex;align-items:flex-start;gap:8px;margin-bottom:8px'
			}, [
				// 标题与说明占满剩余宽度，按钮固定在右下角。
				// 标题必须 nowrap，否则窄屏下中文会被压成「运行日 / 志」。
				E('div', { 'style': 'flex:1 1 auto;min-width:0' }, [
					E('strong', { 'style': 'display:block;font-size:14px;white-space:nowrap' }, title),
					hint ? E('span', { 'style': 'display:block;margin-top:3px;font-size:11.5px;line-height:1.5;opacity:.55' }, hint) : ''
				]),
				btnClear
			]),
			box
		]);
	},

	refreshLog: function(kind, box) {
		this.fetchLogs(kind).then(function(r) {
			var lines = (r && r.lines) || [];
			box.textContent = lines.length ? lines.join('\n') : '（暂无记录）';
			box.scrollTop = box.scrollHeight;
		});
	},

	// 通知设置区
	notifyPanel: function() {
		var self = this;

		// 一整条推送地址，不再拆成「地址 + token」两个框。
		// token 就在地址里，服务商给什么就贴什么，界面不猜格式。
		var inUrl = E('input', {
			'type': 'text',
			'class': 'cbi-input-text',
			'style': 'width:100%;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px',
			'placeholder': 'https://sms.onepve.com/message?token=xxxxxx'
		});

		var inTitle = E('input', {
			'type': 'text', 'class': 'cbi-input-text', 'style': 'width:100%'
		});
		var inTmo = E('input', {
			'type': 'text', 'class': 'cbi-input-text', 'style': 'width:90px'
		});
		var cbOn = E('input', {
			'type': 'checkbox', 'style': 'width:20px;height:20px;accent-color:#2e7d32'
		});

		var stateLine = E('div', {
			'style': 'font-size:12px;opacity:.6;margin-bottom:14px'
		}, '加载中…');

		var row = function(label, control, hint) {
			return E('div', { 'style': 'margin-bottom:14px' }, [
				E('div', { 'style': 'font-size:13px;font-weight:600;margin-bottom:5px' }, label),
				control,
				hint ? E('div', { 'style': 'font-size:11.5px;opacity:.55;margin-top:4px' }, hint) : ''
			]);
		};

		var fill = function(n) {
			n = n || {};
			if (n.configured === 1)
				stateLine.textContent = '通道已配置 · ' +
					(n.enabled === '1' ? '网络恢复后会通知您' : '通知已关闭');
			else
				stateLine.textContent = '尚未配置通知通道';

			inUrl.value = n.url || '';
			// 记下加载时的原值：保存时拿它比对，没动过就告诉后端沿用旧值，
			// 避免地址栏被清空一次就真把 token 弄丢。
			inUrl.dataset.loaded = inUrl.value;
			inTitle.value = n.title_prefix || '光猫网络守护';
			inTmo.value = n.timeout || '10';
			cbOn.checked = n.enabled === '1';
		};

		this.fetchNotify().then(fill);

		var saveBtn = E('button', {
			'class': 'cbi-button cbi-button-apply',
			'click': ui.createHandlerFn(this, function() {
				var cur = inUrl.value.trim();
				var untouched = (cur === (inUrl.dataset.loaded || ''));
				var args = [
					'notify_set',
					cbOn.checked ? '1' : '0',
					cur,
					inTitle.value.trim(),
					inTmo.value.trim(),
					'1',
					untouched ? '1' : '0'
				];
				return fs.exec('/usr/libexec/pon-healer-rpcd', args).then(function() {
					self.notify('通知设置已保存，下一轮巡检生效');
					return self.fetchNotify();
				}).then(fill).catch(function(e) {
					self.notify('保存失败：' + e, 'error');
				});
			})
		}, '保存设置');

		// 发一条测试通知：真正走一遍通道，发到您手上的接收端。
		// 为什么要有这个按钮：通道是否可用跟「填没填、开没开」不是一回事——
		// 地址填错一位、token 过期、网关换了鉴权方式，界面看着都一切正常，
		// 直到真断网才发现通知根本发不出去。只有真发一条才知道通不通。
		var testBtn = E('button', {
			'class': 'cbi-button',
			'style': 'font-size:12.5px;padding:6px 18px',
			'click': ui.createHandlerFn(this, function() {
				var cur = inUrl.value.trim();

				if (!cur) {
					self.notify('先把推送地址填上，再点测试', 'error');
					return;
				}

				var send = function() {
					testBtn.disabled = true;
					var oldText = testBtn.textContent;
					testBtn.textContent = '发送中…';

					return fs.exec_direct('/usr/libexec/pon-healer-rpcd', ['notify_test'], 'json')
						.then(function(res) {
							if (res && res.ok === 1)
								self.notify('测试通知已发出，请看接收端是否收到', 'success');
							else
								throw new Error((res && res.error) || '发送失败');
						})
						.catch(function(e) {
							self.notify('测试失败：' + ((e && e.message) || e), 'error');
						})
						.then(function() {
							testBtn.disabled = false;
							testBtn.textContent = oldText;
						});
				};

				// 地址框改过还没保存时，先按屏幕上的内容存一遍再测。
				// 否则测的是旧地址，测通了反而误导人——以为新填的能用。
				if (cur !== (inUrl.dataset.loaded || '')) {
					var args = [
						'notify_set',
						cbOn.checked ? '1' : '0',
						cur,
						inTitle.value.trim(),
						inTmo.value.trim(),
						'1',
						'0'
					];
					return fs.exec('/usr/libexec/pon-healer-rpcd', args).then(function() {
						inUrl.dataset.loaded = cur;
						return self.fetchNotify();
					}).then(fill).then(send).catch(function(e) {
						self.notify('保存失败，未发送测试：' + e, 'error');
					});
				}

				return send();
			})
		}, '发一条测试通知');

		return E('div', { 'style': 'margin-top:22px' }, [
			E('div', { 'style': 'display:flex;align-items:baseline;gap:10px;margin-bottom:6px' }, [
				E('strong', { 'style': 'font-size:14px' }, '网络恢复通知'),
				E('span', { 'style': 'font-size:11.5px;opacity:.55' },
					'网络恢复通畅之后发一条；断网期间不发')
			]),
			stateLine,
			E('div', {
				'style': 'padding:16px 18px;border-radius:10px;' +
					'background:var(--background-color-medium,#f5f5f5);' +
					'border:1px solid rgba(128,128,128,.18)'
			}, [
				row('推送地址', inUrl,
					'整条粘进来就行，token 本来就带在地址里，这里原样显示，' +
					'要改就直接改这一整条。'),
				row('通知标题', inTitle, '显示在通知开头，后面自动带上设备名'),
				row('请求超时（秒）', inTmo, '网络刚恢复时可能较慢，建议 10 秒'),
				E('div', { 'style': 'display:flex;align-items:center;gap:10px;margin-bottom:14px' }, [
					cbOn,
					E('div', {}, [
						E('div', { 'style': 'font-size:13px' }, '启用通知'),
						E('div', { 'style': 'font-size:11.5px;opacity:.55;margin-top:2px' },
							'恢复后推送一条，含恢复方式、故障持续多久、故障判据')
					])
				]),
				E('div', {
					'style': 'display:flex;align-items:center;gap:10px;flex-wrap:wrap'
				}, [
					saveBtn,
					testBtn,
					E('div', { 'style': 'font-size:11.5px;opacity:.55' },
						'测试会立刻发一条到您的接收端，收到就说明通')
				])
			])
		]);
	},

	// 手动操作：把「重启 PON」「重启光猫」从命令行搬进界面
	// 运维时不用再找 SSH、记命令，页面上直接点。
	manualPanel: function() {
		var self = this;



		// 重启 PON 线路：不动整机，几秒钟回来，PPPoE 自动重拨
		var ponBtn = E('button', {
			'class': 'cbi-button cbi-button-action',
			'style': 'font-size:12.5px;padding:6px 18px;flex:0 0 auto',
			'click': ui.createHandlerFn(self, function() {
				return ui.showModal(_('重启 PON 线路'), [
					E('p', {}, '只重启 PON 线路，不重启整机：'),
					E('div', { 'style': 'font-size:12.5px;line-height:1.8;opacity:.78;margin:6px 0 4px 4px' }, [
						E('div', {}, '· 外网会中断约 10~30 秒，PPPoE 自动重拨，不用手动拨号'),
						E('div', {}, '· Tailscale、SSH、网页管理都不受影响，不会掉线'),
						E('div', {}, '· 动手前会自动存一份故障现场包，事后可下载分析')
					]),
					E('p', { 'style': 'font-size:12px;opacity:.6;margin-top:8px' },
						'如果只是 PON 侧异常（状态不是 O5、光信号中断、误码飙升），用这个就够。'),
					E('div', { 'class': 'right' }, [
						E('button', { 'class': 'btn', 'click': ui.hideModal }, _('取消')),
						' ',
						E('button', {
							'class': 'cbi-button cbi-button-apply',
							'click': function() {
								ui.hideModal();
								ponBtn.disabled = true;
								fs.exec_direct('/usr/libexec/pon-healer-rpcd',
										['action_pon_restart'], 'json')
									.then(function(res) {
										if (!res || res.ok !== 1)
											throw new Error((res && res.error) || '下发失败');
										self.notify('已下发 PON 线路重启，约 10~30 秒恢复' +
											(res.bundle ? '；重启前现场包：' + res.bundle : ''), 'success');
									})
									.catch(function(e) {
										self.notify('执行失败：' + e, 'error');
									})
									.then(function() { ponBtn.disabled = false; });
							}
						}, _('确定重启 PON'))
					])
				]);
			})
		}, '重启 PON 线路');

		// 重启光猫：整机 reboot，会断网、Tailscale 掉线，必须说清后果
		var rebootBtn = E('button', {
			'class': 'cbi-button cbi-button-reset',
			'style': 'font-size:12.5px;padding:6px 18px;flex:0 0 auto',
			'click': ui.createHandlerFn(self, function() {
				return ui.showModal(_('重启光猫'), [
					E('p', { 'style': 'font-weight:600' }, '这是整机重启，会造成短暂断网。'),
					E('div', { 'style': 'font-size:12.5px;line-height:1.8;opacity:.78;margin:6px 0 4px 4px' }, [
						E('div', {}, '· 当前页面会立即断开，光猫约 1 分钟才能重新上线'),
						E('div', {}, '· 期间全家断网，Tailscale、SSH、网页管理都会掉'),
						E('div', {}, '· 配置不会丢，重启后自动恢复上网')
					]),
					E('p', { 'style': 'font-size:12px;opacity:.6;margin-top:8px' },
						'只有在 PON 重启也没救回来、或者确实需要清空运行状态时才用。'),
					E('div', { 'class': 'right' }, [
						E('button', { 'class': 'btn', 'click': ui.hideModal }, _('取消')),
						' ',
						E('button', {
							'class': 'cbi-button cbi-button-negative',
							'click': function() {
								ui.hideModal();
								rebootBtn.disabled = true;
								fs.exec_direct('/usr/libexec/pon-healer-rpcd',
										['action_reboot', '3'], 'json')
									.then(function(res) {
										if (!res || res.ok !== 1)
											throw new Error((res && res.error) || '下发失败');
										self.notify('光猫将在 3 秒后重启，约 1 分钟后回来', 'warning');
									})
									.catch(function(e) {
										rebootBtn.disabled = false;
										self.notify('执行失败：' + e, 'error');
									});
							}
						}, _('确定重启光猫'))
					])
				]);
			})
		}, '重启光猫');

		return E('div', { 'style': 'margin-top:22px' }, [
			E('div', { 'style': 'display:flex;align-items:baseline;gap:10px;margin-bottom:6px' }, [
				E('strong', { 'style': 'font-size:14px;white-space:nowrap' }, '手动操作'),
				E('span', { 'style': 'font-size:11.5px;opacity:.55' },
					'不用敲命令，直接点就行')
			]),
			E('div', {
				'style': 'padding:14px 18px;border-radius:10px;' +
					'background:var(--background-color-medium,#f5f5f5);' +
					'border:1px solid rgba(128,128,128,.18)'
			}, [
				E('div', {
					'style': 'display:flex;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:12px'
				}, [
					E('div', { 'style': 'flex:1 1 auto;min-width:0' }, [
						E('div', { 'style': 'font-size:13px;font-weight:600;white-space:nowrap' }, '重启 PON 线路'),
						E('div', { 'style': 'font-size:11.5px;opacity:.6;margin-top:3px;line-height:1.55' },
							'只重启 PON 线路，几秒到半分钟恢复，PPPoE 自动重拨。' +
							'整机、SSH、Tailscale 都不受影响。')
					]),
					ponBtn
				]),
				E('div', {
					'style': 'border-top:1px solid rgba(128,128,128,.13);padding-top:12px;' +
						'display:flex;align-items:flex-start;gap:10px;flex-wrap:wrap'
				}, [
					E('div', { 'style': 'flex:1 1 auto;min-width:0' }, [
						E('div', { 'style': 'font-size:13px;font-weight:600;white-space:nowrap' }, '重启光猫'),
						E('div', { 'style': 'font-size:11.5px;opacity:.6;margin-top:3px;line-height:1.55' },
							'整机重启，会断网约 1 分钟，Tailscale 与网页管理一起掉。' +
							'配置不丢，回来照常上网。')
					]),
					rebootBtn
				])
			])
		]);
	},

	// 守护工作原理：流程图 + 参数说明，方便日后回看
	principlePanel: function() {
		var step = function(n, title, desc, accent) {
			return E('div', {
				'style': 'display:flex;gap:12px;padding:11px 0;' +
					'border-bottom:1px solid rgba(128,128,128,.13)'
			}, [
				E('div', {
					'style': 'flex:0 0 22px;height:22px;border-radius:50%;font-size:12px;' +
						'display:flex;align-items:center;justify-content:center;font-weight:600;' +
						'background:' + (accent || 'rgba(46,125,50,.14)') + ';' +
						'color:' + (accent ? '#fff' : '#2e7d32')
				}, String(n)),
				E('div', { 'style': 'flex:1' }, [
					E('div', { 'style': 'font-size:13.5px;font-weight:600;margin-bottom:3px' }, title),
					E('div', { 'style': 'font-size:12px;opacity:.72;line-height:1.6' }, desc)
				])
			]);
		};

		var kv = function(k, v) {
			return E('div', {
				'style': 'display:flex;gap:10px;padding:7px 0;font-size:12.5px;' +
					'border-bottom:1px solid rgba(128,128,128,.1)'
			}, [
				E('div', { 'style': 'flex:0 0 132px;opacity:.62' }, k),
				E('div', { 'style': 'flex:1;font-weight:500' }, v)
			]);
		};

		// 参数表在 render 里生成，填充放到 principlePanel 返回后由调用方触发
		return E('div', { 'style': 'margin-top:22px' }, [
			E('div', { 'style': 'display:flex;align-items:baseline;gap:10px;margin-bottom:4px' }, [
				E('strong', { 'style': 'font-size:14px' }, '网络守护怎么工作'),
				E('span', { 'style': 'font-size:11.5px;opacity:.55' },
					'忘了它是怎么判断的，看这一节')
			]),
			E('div', { 'style': 'font-size:12px;opacity:.6;margin-bottom:12px;line-height:1.6' },
				'整个网络守护都跑在光猫本机上，不依赖外部主机，也不用 SSH 或定时任务。' +
				'断网时它自己判断、自己动手，网通了再发一条通知给您。'),

			// 正常 vs 故障两条路径
			E('div', {
				'style': 'padding:6px 18px 2px;border-radius:10px;margin-bottom:16px;' +
					'background:var(--background-color-medium,#f5f5f5);' +
					'border:1px solid rgba(128,128,128,.18)'
			}, [
				step(1, '每 60 秒查一次网络通不通',
					'往三个公共 DNS 服务器各发一个 ping 包（阿里 223.5.5.5、腾讯 119.29.29.29、' +
					'百度 180.76.76.76），不解析域名，直接看能不能收到回应。' +
					'只要有一个通就算外网正常，用三个是防止某一家抽风被误判成断网。'),
				step(2, '网络正常：什么都不写',
					'只把「最近正常时间」记在内存里，不往日志写一个字。' +
					'所以日志平时是空的——这是故意的，网络好着不需要留记录。'),
				step(3, '连续两次都不通，才算真断网',
					'偶尔 ping 不通可能只是丢了个包。必须连续两轮（约两分钟）都不通，才认定是真断网，' +
					'免得网络抖一下就白重启一次。'),
				step(4, '确认断网，先留一份现场',
					'把线路状态、光信号、光功率、误码变化这些当场记下来，存进故障取证日志。' +
					'只在情况真的变了才再记一条，不会每轮重复刷。'),
				step(5, '第一步：重启 PON 线路',
					'重启光猫的 PON 线路，实测约 2 秒完成，PPPoE 会自动断开重拨，不用手动拨号。' +
					'重启后等一会儿（默认 4 轮 × 20 秒），看外网回来没有。', 'rgba(239,108,0,.85)'),
				step(6, '通了：发一条恢复通知',
					'通知里写清楚什么时候恢复的、怎么恢复的、断了多久、当时是什么故障。' +
					'发完这一条就结束，这次的事就算结了。', 'rgba(46,125,50,.85)'),
				step(7, '还没通：第二步，重启整机',
					'只有第一步连续两次都没救回来、并且第二步开关是开着的，才会走这一步。' +
					'整机会断网约 1 分钟，Tailscale 和网页管理会一起掉，但配置不丢。' +
					'不想让它自动重启整机，把这个开关关掉就行。',
					'rgba(198,40,40,.85)')
			]),

			// 关键参数（数值由后端实时读取配置）
			E('div', { 'style': 'font-size:13px;font-weight:600;margin:0 0 6px 2px' }, '当前生效的设置'),
			E('div', {
				'id': 'ph-params',
				'style': 'padding:4px 18px 10px;border-radius:10px;margin-bottom:16px;' +
					'background:var(--background-color-medium,#f5f5f5);' +
					'border:1px solid rgba(128,128,128,.18)'
			}, kv('读取中', '…')),

			// 几个容易被误解的点
			E('div', { 'style': 'font-size:13px;font-weight:600;margin:0 0 6px 2px' }, '几点说明'),
			E('div', {
				'style': 'font-size:12px;opacity:.72;line-height:1.85;' +
					'padding:12px 18px;border-radius:10px;' +
					'background:rgba(46,125,50,.06);border:1px solid rgba(46,125,50,.16)'
			}, [
				E('div', {}, '· 断网时为什么不发通知：网都断了，通知也发不出去，' +
					'硬等它超时只会耽误恢复。所以只在网通了之后才发。'),
				E('div', { 'style': 'margin-top:5px' }, '· 每次恢复都会发：不搞「半小时只发一条」那种去重。' +
					'短时间内反复断网本身就不正常，真发生了就该每次都告诉您。'),
				E('div', { 'style': 'margin-top:5px' }, '· 网络正常时不写日志：日志里只有故障和恢复动作。' +
					'如果日志一直是空的，说明网络一直好着，不是守护没在跑。'),
				E('div', { 'style': 'margin-top:5px' }, '· 不改任何网络设置：守护只读取线路状态、只做重启动作，' +
					'不碰您的宽带配置，不会把设置改坏。')
			])
		]);
	},

	// 探测地址的说明文字：把裸 IP 翻成"这是谁、在哪"
	//
	// 守护本身只认 IP（ping 不发 DNS 查询，所以必须写 IP）。
	// 但界面上光给三个数字，没人知道是哪家、国内还是国外，
	// 看着还以为是 DNS 设置项。这里补上归属，按原顺序排列。
	pingTargetsText: function(raw) {
		var KNOWN = {
			'223.5.5.5':     { name: '阿里', cn: true },
			'223.6.6.6':     { name: '阿里', cn: true },
			'119.29.29.29':  { name: '腾讯', cn: true },
			'180.76.76.76':  { name: '百度', cn: true },
			'114.114.114.114': { name: '114', cn: true },
			'1.1.1.1':       { name: 'Cloudflare', cn: false },
			'1.0.0.1':       { name: 'Cloudflare', cn: false },
			'8.8.8.8':       { name: 'Google', cn: false },
			'8.8.4.4':       { name: 'Google', cn: false },
			'9.9.9.9':       { name: 'Quad9', cn: false },
			'208.67.222.222': { name: 'OpenDNS', cn: false },
			'208.67.220.220': { name: 'OpenDNS', cn: false }
		};

		var list = String(raw == null || raw === ''
			? '223.5.5.5 119.29.29.29 180.76.76.76' : raw).trim().split(/\s+/);
		var parts = [];

		for (var i = 0; i < list.length; i++) {
			var ip = list[i];
			if (!ip) continue;
			var k = KNOWN[ip];
			parts.push(k ? (k.name + ' ' + ip + (k.cn ? '（国内）' : '（国外）')) : ip);
		}

		return parts.join('、');
	},

	// 填充参数表（必须在 DOM 挂载后调用）
	fillParams: function() {
		var self = this;
		this.fetchParams().then(function(p) {
			var box = document.getElementById('ph-params');
			if (!box) return;
			p = p || {};
			var rows = [
				['多久查一次', '每 ' + (p.interval || '60') + ' 秒'],
				['几次不通算断网', '连续 ' + (p.fail_threshold || '2') + ' 次'],
				['第一步：重启 PON 线路', String(p.auto_recovery) === '0'
					? '已关闭（只记录，不动手）'
					: '开启：断网就自动重启线路'],
				['第二步：重启整机', String(p.auto_reboot) === '0'
					? '已关闭：停在第一步，等您手动处理'
					: '开启：第一步两次都不行时才用'],
				['第一步最短间隔', Math.round((parseInt(p.pon_backoff) || 420) / 60) + ' 分钟内不会重复重启'],
				['第二步最短间隔', Math.round((parseInt(p.reboot_backoff) || 1800) / 60) + ' 分钟内不会重复重启'],
				['重启后等多久', '最多 ' + (p.pon_wait_rounds || '4') + ' 轮 × ' +
					(p.pon_wait_gap || '20') + ' 秒（约 ' +
					Math.round((parseInt(p.pon_wait_rounds) || 4) * (parseInt(p.pon_wait_gap) || 20) / 60) + ' 分钟）'],
				// 这里探测的是"能不能上网"，用的是往公共地址发 ping 包，
				// 不是解析域名。这三个地址恰好都是公共 DNS 服务器，
				// 因为它们常年不宕机、好记，所以被拿来当锚点。
				// 标签必须说清这一点，否则容易被误读成"配置 DNS"。
				['探测哪些地址', self.pingTargetsText(p.ping_targets)],
				['误码多少算异常', (p.mac_err_storm || '30') + ' 次/轮'],
				['运行日志怎么清', '超过 ' + (p.log_max_kb || '512') + ' KB 自动清掉旧内容，保留最后 ' +
					(p.log_keep_lines || '2000') + ' 行']
			];
			var kvRow = function(k, v) {
				return E('div', {
					'style': 'display:flex;gap:12px;padding:7px 0;font-size:12.5px;' +
						'border-bottom:1px solid rgba(128,128,128,.1)'
				}, [
					// 标签列不换行：最长的「第一步：重启 PON 线路」实测 134px，
					// 原来写死 132px 就差两个像素，桌面端会把「路」挤到下一行。
					// 用 148px 固定宽度并禁止折行，值列再长也只在自己那侧换。
					E('div', {
						'style': 'flex:0 0 148px;opacity:.62;white-space:nowrap'
					}, k),
					E('div', { 'style': 'flex:1;min-width:0;font-weight:500' }, v)
				]);
			};
			self.clearNode(box);
			rows.forEach(function(r) { box.appendChild(kvRow(r[0], r[1])); });
		});
	},

	// 故障现场包：断线瞬间自动打包，留作事后分析
	bundlePanel: function() {
		var self = this;

		var listBox = E('div', { 'style': 'font-size:12.5px;opacity:.7;padding:8px 0' }, '读取中…');

		var renderList = function(data) {
			var arr = (data && data.bundles) || [];
			self.clearNode(listBox);
			listBox.style.opacity = '1';
			listBox.style.padding = '0';

			if (!arr.length) {
				listBox.appendChild(E('div', {
					'style': 'font-size:12.5px;opacity:.6;padding:12px 0'
				}, '暂无现场包。只有在确认断网并准备恢复时才会自动生成一份。'));
				return;
			}

			arr.forEach(function(b) {
				var dlBtn = E('button', {
					'class': 'cbi-button cbi-button-action',
					'style': 'font-size:12px;padding:3px 12px',
					'click': ui.createHandlerFn(self, function() {
						var prepared = null;
						dlBtn.disabled = true;
						return fs.exec_direct('/usr/libexec/pon-healer-rpcd',
								['bundle_prepare', b.name], 'json')
							.then(function(res) {
								if (!res || res.ok !== 1)
									throw new Error((res && res.error) || '准备失败');
								prepared = res;
								// 二进制必须走 cgi-download（read_direct）。
								// fs.read 只接受一个参数、按文本经 ubus 传输，
								// gzip 会被转码破坏，后面 atob 必然抛异常——这就是
								// 之前一直显示「下载失败」的真正原因。
								return fs.read_direct('/tmp/pon-debug.tar.gz', 'blob');
							})
							.then(function(blob) {
								if (!blob || !blob.size)
									throw new Error('下载内容为空');
								var url = URL.createObjectURL(blob);
								var a = E('a', { 'href': url, 'download': b.name });
								document.body.appendChild(a);
								a.click();
								document.body.removeChild(a);
								setTimeout(function() { URL.revokeObjectURL(url); }, 10000);
								self.notify('已开始下载 ' + b.name + '（' +
										(prepared.size_kb || Math.round(blob.size / 1024)) + ' KB）', 'success');
							})
							.catch(function(e) {
								self.notify('下载失败：' + e, 'error');
							})
							.then(function() { dlBtn.disabled = false; });
					})
				}, '下载');

				var delBtn = E('button', {
					'class': 'cbi-button cbi-button-reset',
					'style': 'font-size:12px;padding:3px 12px',
					'click': ui.createHandlerFn(self, function() {
						return ui.showModal(_('确认删除'), [
							E('p', {}, '确定删除现场包 ' + b.name + ' 吗？删除后无法恢复。'),
							E('div', { 'class': 'right' }, [
								E('button', {
									'class': 'btn',
									'click': ui.hideModal
								}, _('取消')),
								' ',
								E('button', {
									'class': 'cbi-button cbi-button-negative',
									'click': function() {
										ui.hideModal();
										fs.exec_direct('/usr/libexec/pon-healer-rpcd',
												['bundle_delete', b.name], 'json')
											.then(function() {
												self.notify('现场包已删除：' + b.name, 'success');
												self.fetchBundles().then(renderList);
											})
											.catch(function(e) {
												self.notify('删除失败：' + e, 'error');
											});
									}
								}, _('删除'))
							])
						]);
					})
				}, '删除');

				listBox.appendChild(E('div', {
					'style': 'display:flex;align-items:center;gap:10px;padding:9px 0;' +
						'border-bottom:1px solid rgba(128,128,128,.12)'
				}, [
					E('div', { 'style': 'flex:1 1 auto;min-width:0' }, [
						E('div', {
							'style': 'font-size:13px;font-family:monospace;' +
								'overflow:hidden;text-overflow:ellipsis;white-space:nowrap'
						}, b.name),
						E('div', { 'style': 'font-size:11.5px;opacity:.6;margin-top:2px' },
							'采集于 ' + b.time + ' · ' + b.size_kb + ' KB')
					]),
					dlBtn, delBtn
				]));
			});
		};

		this.fetchBundles().then(renderList);

		var grabBtn = E('button', {
			'class': 'cbi-button cbi-button-apply',
			'style': 'font-size:12.5px;padding:5px 16px',
			'click': ui.createHandlerFn(self, function() {
				grabBtn.disabled = true;
				return fs.exec_direct('/usr/libexec/pon-healer-rpcd',
						['bundle_snapshot'], 'json')
					.then(function(res) {
						if (!res || res.ok !== 1)
							throw new Error((res && res.error) || '采集失败');
						self.notify('已采集一份现场快照：' + res.name, 'success');
						return self.fetchBundles().then(renderList);
					})
					.catch(function(e) {
						self.notify('采集失败：' + e, 'error');
					})
					.then(function() { grabBtn.disabled = false; });
			})
		}, '立即采集一份');

		return E('div', { 'style': 'margin-top:22px' }, [
			E('div', { 'style': 'display:flex;align-items:baseline;gap:10px;margin-bottom:6px' }, [
				E('strong', { 'style': 'font-size:14px' }, '故障现场包'),
				E('span', { 'style': 'font-size:11.5px;opacity:.55' },
					'断网确认的那一瞬间自动打包，留作事后分析')
			]),
			E('div', {
				'style': 'padding:14px 18px;border-radius:10px;' +
					'background:var(--background-color-medium,#f5f5f5);' +
					'border:1px solid rgba(128,128,128,.18)'
			}, [
				E('div', { 'style': 'font-size:12px;opacity:.72;line-height:1.75;margin-bottom:12px' }, [
					E('div', {}, '· 为什么要在故障瞬间抓：PON 线路重启会把驱动寄存器和计数器清零，' +
						'恢复之后再抓只剩一份健康快照，对定位根因毫无价值。'),
					E('div', { 'style': 'margin-top:4px' }, '· 包内 18 个文件：线路状态、注册状态、光模块、' +
						'时钟同步、数据通路、MAC 寄存器、内核日志、系统资源、接口流量、中断分布、' +
						'运行服务、组播 IPTV、守护状态、PPPoE，每一项都带中文说明怎么看。'),
					E('div', { 'style': 'margin-top:4px' }, '· 只保留最近 8 份，超出自动删最老的，不会把光猫塞满。')
				]),
				E('div', { 'style': 'display:flex;align-items:center;gap:12px;margin-bottom:10px' }, [
					grabBtn,
					E('span', { 'style': 'font-size:11.5px;opacity:.55' },
						'不等到断网，现在就先采一份留底做对照')
				]),
				listBox
			])
		]);
	},

	fetchBundles: function() {
		return fs.exec_direct('/usr/libexec/pon-healer-rpcd', ['bundles'], 'json')
			.catch(function() { return { bundles: [] }; });
	},

	render: function() {
		var self = this;

		var statusBox = E('div', {
			'style': 'display:flex;gap:12px;flex-wrap:wrap'
		}, '加载中…');

		var switchCb = E('input', {
			'type': 'checkbox',
			'id': 'ph-enabled',
			'style': 'width:44px;height:24px;cursor:pointer;accent-color:#2e7d32'
		});

		// 记录真实状态，供开关回滚用（避免用 !want 猜）
		var switchState = true;

		var applyStatus = function(s) {
			s = s || {};
			var running = s.running === 1;
			var enabled = String(s.enabled) === '1' || s.enabled === 1;
			var streak = s.fail_streak || 0;

			var tone = 'ok', text = '运行中';
			if (!enabled) { tone = 'warn'; text = '已停用'; }
			else if (!running) { tone = 'bad'; text = '未运行'; }

			// 与脚本里 set_state last_result 的取值一一对应，
			// 漏一个就会把英文原样显示出来
			var lastResultText = {
				'none': '还没出过事',
				'recovered': '已自行恢复',
				'pon_restart_recovered': '重启线路后恢复了',
				'reboot_pending': '重启整机后待确认'
			}[s.last_result] || '未知状态';

			// 先清空占位文字，再逐个追加状态卡
			self.clearNode(statusBox);
			statusBox.appendChild(self.card('守护状态', text,
				enabled ? ('每 ' + s.interval + ' 秒查一次') : '已在界面关掉', tone));
			statusBox.appendChild(self.card('PON 状态', s.pon_state || '未知',
				'光信号 ' + (s.pon_optical === 'true' ? '正常' : (s.pon_optical === 'false' ? '中断' : '未知')) +
				(s.pon_rx ? ' · ' + s.pon_rx + ' dBm' : ''),
				s.pon_state === 'O5' ? 'ok' : 'warn'));
			statusBox.appendChild(self.card('连续不通', String(streak) + ' 次',
				'连续 2 次就动手恢复', streak >= 2 ? 'bad' : (streak > 0 ? 'warn' : 'ok')));
			var actionNote = s.last_action_ago
				? (s.last_action + ' · ' + s.last_action_ago)
				: (s.last_result === 'recovered' ? '自己缓过来了，没动手' : '还没动手处理过');
			statusBox.appendChild(self.card('上次处理结果', lastResultText, actionNote,
				s.last_result === 'pon_restart_recovered' ? 'warn' : 'ok'));
			statusBox.appendChild(self.card('累计误码', String(s.total_err || 0),
				'线路误码累计次数', (s.total_err || 0) > 0 ? 'warn' : 'ok'));

			// 心跳：进程在跑 ≠ 真的在工作。守护每轮开头写 last_cycle，
			// 若这个时间停在原地（超过 3 个巡检周期），说明卡在驱动里了。
			var hb = Number(s.last_cycle_ago_sec || 0);
			var stalled = (s.last_cycle && hb > Math.max(180, (s.interval || 60) * 3));
			statusBox.appendChild(self.card('上次巡检',
				s.last_cycle ? (s.last_cycle_ago || '刚刚') : '还没跑过',
				stalled ? '三个周期没动静了，守护可能卡住' : '每次巡检都会更新',
				stalled ? 'bad' : 'ok'));

			switchState = enabled;
			switchCb.checked = enabled;
		};

		var refresh = function() {
			self.fetchStatus().then(applyStatus);
		};
		refresh();
		poll.add(refresh, 10);

		// 开关：点击时先还原显示，等用户确认后才真正改变，取消则保持原样
		switchCb.addEventListener('change', function() {
			var want = switchCb.checked;      // 用户想切到的状态
			var prev = switchState;           // 当前真实状态
			switchCb.checked = prev;          // 立刻还原：未确认前不改变显示

			ui.showModal(_('确认操作'), [
				E('p', {}, want ? _('确定要开启网络守护吗？开启后断网时会自动重启 PON 线路，必要时重启整机。')
					: _('确定要关闭网络守护吗？关闭后断网不会再自动处理，只能手动重启。')),
				E('div', { 'class': 'right' }, [
					E('button', {
						'class': 'btn',
						'click': function() {
							// 取消：显示保持还原后的原状态
							switchCb.checked = prev;
							ui.hideModal();
						}
					}, _('取消')),
					E('button', {
						'class': 'cbi-button cbi-button-apply',
						'click': function() {
							// section 名是 main，不是包名
							uci.set('pon-healer', 'main', 'enabled', want ? '1' : '0');
							uci.save().then(function() {
								return uci.apply();
							}).then(function() {
								return fs.exec('/etc/init.d/pon-healer', ['restart']);
							}).then(function() {
								switchCb.checked = want;
								ui.hideModal();
								self.notify(want ? '网络守护已开启' : '网络守护已关闭', 'success');
								setTimeout(refresh, 1500);
							}).catch(function(e) {
								switchCb.checked = prev;
								ui.hideModal();
								self.notify('操作失败：' + e, 'error');
							});
						}
					}, _('确定'))
				])
			]);
		});

		var view_ = E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, _('网络守护')),
			E('div', {
				'class': 'cbi-map-descr',
				'style': 'margin-bottom:16px'
			}, _('网络守护常驻在光猫本机。检测到外网断开，就先重启 PON 线路让 PPPoE 重新拨号；' +
			'连续两次都救不回来，再重启整机。整个过程不依赖任何外部主机，也不用 SSH。')),

			// 开关
			E('div', {
				'style': 'display:flex;align-items:center;gap:14px;padding:16px 18px;border-radius:10px;' +
					'margin-bottom:18px;background:var(--background-color-medium,#f5f5f5);' +
					'border:1px solid rgba(128,128,128,.18)'
			}, [
				switchCb,
				E('div', {}, [
					E('div', { 'style': 'font-size:15px;font-weight:600' }, _('网络守护总开关')),
					E('div', { 'style': 'font-size:12px;opacity:.6;margin-top:3px' },
						_('关掉之后守护进程退出，断网也不会自动处理了'))
				])
			]),

			statusBox,

			this.manualPanel(),

			this.principlePanel(),

			this.logPanel(_('运行日志'), 'events',
				_('只记故障和恢复动作，平时不写；写满自动清理旧内容')),
			this.logPanel(_('故障取证日志'), 'fault',
				_('只在网络探测失败时记录，完整保留，不自动清理')),

			this.bundlePanel(),

			this.notifyPanel()
		]);

		// 页面结构已生成，此时再填参数表
		setTimeout(function() { self.fillParams(); }, 0);

		return view_;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
