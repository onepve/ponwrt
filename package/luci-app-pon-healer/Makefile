# SPDX-License-Identifier: GPL-2.0-only

include $(TOPDIR)/rules.mk

LUCI_TITLE:=PON self-healing daemon (self-check, PON restart recovery, web UI)
LUCI_DESCRIPTION:=Runs on the ONU itself: detects loss of connectivity, reads PON and \
optical telemetry, and restarts the PON line (PPPoE re-dials automatically) without any \
external host. Includes a web page with on/off switch, live status, logs, and a decoupled \
notification channel configuration (credentials never compiled into the firmware).
LUCI_DEPENDS:=+luci-base +jshn +jsonfilter
PKG_VERSION:=1.2.0
PKG_RELEASE:=1

PKG_LICENSE:=GPL-2.0-only

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage: feed scanner marker; luci.mk generates the package rules.
