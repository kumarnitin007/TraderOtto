"use client";

import { useEffect, useState } from "react";
import { BrokerSettings, BROKER_RETURN_HASH } from "@/components/settings/BrokerSettings";
import { NotificationSettings } from "@/components/settings/NotificationSettings";
import type { TraderSettingsSection } from "@/components/settings/NotificationSettings";
import { PositionFilterSettings } from "@/components/settings/PositionFilterSettings";
import { SettingsDetailScreen } from "@/components/settings/SettingsPrimitives";
import { TraderSettingsScreen } from "@/components/settings/TraderSettingsScreen";
import { TradeDataSettings } from "@/components/settings/TradeDataSettings";

const SECTION_META: Record<TraderSettingsSection, { title: string; eyebrow: string }> = {
  alerts: { title: "Alerts & channels", eyebrow: "Notification settings" },
  muted: { title: "Muted alerts", eyebrow: "Notification settings" },
  risk: { title: "Position risk rules", eyebrow: "Trading settings" },
  filters: { title: "Positions filters", eyebrow: "Trading settings" },
  timing: { title: "Timing & quiet hours", eyebrow: "Notification settings" },
  data: { title: "Import & export", eyebrow: "Trade data" },
  brokers: { title: "Brokerage connections", eyebrow: "Trade data" },
};

export default function SettingsPage() {
  const [section, setSection] = useState<TraderSettingsSection | null>(null);

  // Deep link: /settings/#brokers (used by the Brokers tab and the SnapTrade return redirect).
  useEffect(() => {
    if (window.location.hash === BROKER_RETURN_HASH) {
      setSection("brokers");
    }
  }, []);

  return (
    <>
      <TraderSettingsScreen onOpen={setSection} />
      {section && (
        <SettingsDetailScreen
          title={SECTION_META[section].title}
          eyebrow={SECTION_META[section].eyebrow}
          onClose={() => {
            setSection(null);
            if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
          }}
        >
          {section === "data" ? (
            <TradeDataSettings />
          ) : section === "brokers" ? (
            <BrokerSettings />
          ) : section === "filters" ? (
            <PositionFilterSettings />
          ) : (
            <NotificationSettings section={section} />
          )}
        </SettingsDetailScreen>
      )}
    </>
  );
}
