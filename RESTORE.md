# ZN504XG-D PonWrt 固件编译恢复说明

> 本文件记录编译固件时额外带入光猫、但**不在固件包内**的组件。
> 刷固件后这些组件会丢失，需按本说明从备份目录恢复。

---

## 一、刷固件后会丢的：Tailscale 二进制

固件已经固化了 tailscale 的**配置文件**和**自启脚本**（在 `files/etc/config/tailscale`、`files/etc/init.d/tailscale`、`files/etc/uci-defaults/98-tailscale-enable`），但**二进制不在固件内**，刷完会丢。

### 备份位置（小主机）

```
/data/ponwrt-restore/tailscale/
├── tailscaled          # 主服务二进制 (41MB)
├── tailscale           # CLI 工具 (32MB)
├── tailscaled.state    # 节点认证状态 (2.5KB)
└── RESTORE.md          # 本说明
```

### 刷固件后恢复步骤

```bash
# 1. 从光猫无法操作，用小主机 SSH 到光猫执行
ssh -p 61368 root@10.1.1.1

# 2. 在光猫上创建目录并传输二进制（通过 scp 从网关节点或小主机中转）
#    若小主机能直连光猫：
scp /data/ponwrt-restore/tailscale/tailscaled root@10.1.1.1:/opt/tailscale/tailscaled
scp /data/ponwrt-restore/tailscale/tailscale root@10.1.1.1:/opt/tailscale/tailscale
scp /data/ponwrt-restore/tailscale/tailscaled.state root@10.1.1.1:/opt/tailscale/state/tailscaled.state

# 3. 设置可执行权限
chmod +x /opt/tailscale/tailscaled /opt/tailscale/tailscale

# 4. 启动 tailscale（固件的 init.d 脚本会自动等待二进制就绪后启动）
/etc/init.d/tailscale start
# 或重启光猫让 S95tailscale 自启

# 5. 验证
tailscale status
# 应显示 ponwrt-modem 节点已连接
```

### 说明

- **tailscaled.state** 保留节点认证状态，刷完恢复后**无需重新登录** Tailscale
- 固件的 `S95tailscale` 脚本设计为等待二进制出现（最多 180 秒），二进制到位后自动启动
- 代理走 `10.1.1.10:7890`（mihomo），配置在 `/etc/config/tailscale`，已固化在固件中，不丢
- `accept_dns=0`，不碰 DNS，防止 DNS 被改写导致断网

---

## 二、固件产物

| 文件 | 说明 |
|------|------|
| `ponwrt-airoha-an7581-znxt_zn504xg-d-squashfs-sysupgrade.itb` | 正式升级固件 |
| `ponwrt-airoha-an7581-znxt_zn504xg-d-initramfs-recovery.itb` | 恢复镜像 |

位置：`repo/bin/targets/airoha/an7581/`

---

## 三、编译带入的定制项清单

| 项目 | 位置 | 是否在固件内 | 刷固件后 |
|------|------|:--:|------|
| Tailscale 配置 | `/etc/config/tailscale` | ✅ 固化在 files/ | 不丢 |
| Tailscale 自启脚本 | `/etc/init.d/tailscale` | ✅ 固化在 files/ | 不丢 |
| Tailscale 自动启用 | `/etc/uci-defaults/98-tailscale-enable` | ✅ 固化在 files/ | 不丢 |
| Tailscale 二进制 | `/opt/tailscale/tailscaled` | ❌ 不在固件内 | **丢失，需按本文件恢复** |
| Tailscale CLI | `/opt/tailscale/tailscale` | ❌ 不在固件内 | **丢失，需按本文件恢复** |
| Tailscale 状态 | `/opt/tailscale/state/tailscaled.state` | ❌ 不在固件内 | **丢失，需按本文件恢复** |
| 主题 vantage v1.2.0 | 固件内置 | ✅ 编译进固件 | 不丢（光猫当前 v1.0.17，需刷固件或单独升级） |
| luci-app-vantage-traffic | 固件内置 | ✅ 编译进固件 | 不丢（光猫当前未装） |
| network 配置（norelease 等） | 固件内置 | ✅ 固化在 files/ | 不丢 |

---

## 四、主题升级替代方案

**如果不急于刷固件**，光猫上的 vantage 主题可以从 v1.0.17 单独通过 apk 升级到 v1.2.0，无需刷固件。
详见：光猫 `apk` 源中若能找到 `luci-theme-vantage-1.2.0`、`luci-app-vantage-1.2.0`、`luci-app-vantage-traffic-1.2.0` 包，直接安装即可。
