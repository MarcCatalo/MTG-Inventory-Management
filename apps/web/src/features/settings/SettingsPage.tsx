import type { Settings } from "@mtg-inventory/shared";
import { Moon } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import {
  applyMultiplierToAllLots,
  fetchSettings,
  updateSettings,
} from "../../app/apiClient";

const CONDITION_KEYS = [
  ["NM", "condition_pct_nm"],
  ["LP", "condition_pct_lp"],
  ["MP", "condition_pct_mp"],
  ["HP", "condition_pct_hp"],
  ["DMG", "condition_pct_dmg"],
] as const;

type ConditionPctKey = (typeof CONDITION_KEYS)[number][1];

const DEFAULT_CONDITION_PCT: Record<ConditionPctKey, string> = {
  condition_pct_nm: "100",
  condition_pct_lp: "85",
  condition_pct_mp: "70",
  condition_pct_hp: "55",
  condition_pct_dmg: "40",
};

interface SettingsPageProps {
  isDarkMode: boolean;
  setIsDarkMode: (value: boolean) => void | Promise<void>;
  onSettingsSaved: (settings: Settings) => void;
}

export function SettingsPage({
  isDarkMode,
  setIsDarkMode,
  onSettingsSaved,
}: SettingsPageProps) {
  const [defaultMultiplier, setDefaultMultiplier] = useState("50");
  const [savedMultiplier, setSavedMultiplier] = useState("50");
  const [applyToAllLots, setApplyToAllLots] = useState(true);
  const [priceRefreshHours, setPriceRefreshHours] = useState("24");
  const [defaultCondition, setDefaultCondition] = useState("NM");
  const [defaultLanguage, setDefaultLanguage] = useState("en");
  const [conditionPct, setConditionPct] = useState(DEFAULT_CONDITION_PCT);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    fetchSettings()
      .then((settings) => {
        setDefaultMultiplier(settings.default_multiplier);
        setSavedMultiplier(settings.default_multiplier);
        setPriceRefreshHours(settings.price_refresh_hours);
        setDefaultCondition(settings.default_condition);
        setDefaultLanguage(settings.default_language);
        setConditionPct({
          condition_pct_nm: settings.condition_pct_nm,
          condition_pct_lp: settings.condition_pct_lp,
          condition_pct_mp: settings.condition_pct_mp,
          condition_pct_hp: settings.condition_pct_hp,
          condition_pct_dmg: settings.condition_pct_dmg,
        });
      })
      .catch(() => setStatus("Could not load saved settings."));
  }, []);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const multiplier = Number(defaultMultiplier);
    if (!Number.isFinite(multiplier) || multiplier < 0) {
      setStatus("Multiplier must be a number of 0 or more.");
      return;
    }
    const multiplierChanged = multiplier !== Number(savedMultiplier);
    const invalidPct = Object.values(conditionPct).some((value) => {
      const pct = Number(value);
      return value.trim() === "" || !Number.isFinite(pct) || pct < 0 || pct > 200;
    });
    if (invalidPct) {
      setStatus("Condition percentages must be numbers from 0 to 200.");
      return;
    }
    const settings = await updateSettings({
      default_multiplier: defaultMultiplier,
      price_refresh_hours: priceRefreshHours,
      default_condition: defaultCondition,
      default_language: defaultLanguage,
      ...conditionPct,
      theme: isDarkMode ? "dark" : "light",
    });
    setSavedMultiplier(settings.default_multiplier);
    if (multiplierChanged && applyToAllLots) {
      try {
        const updated = await applyMultiplierToAllLots(multiplier);
        setStatus(
          `Settings saved. Multiplier ${multiplier} applied to ${updated} lot${updated === 1 ? "" : "s"}.`,
        );
      } catch {
        setStatus("Settings saved, but the multiplier could not be applied to existing lots.");
      }
    } else {
      setStatus("Settings saved.");
    }
    onSettingsSaved(settings);
  }

  return (
    <form className="settings-grid" onSubmit={handleSave}>
      <div className="panel settings-panel">
        <h2>Defaults</h2>
        <label>
          Default multiplier
          <input
            inputMode="decimal"
            onChange={(event) => setDefaultMultiplier(event.target.value)}
            value={defaultMultiplier}
          />
        </label>
        <label className="setting-switch">
          Apply a changed multiplier to all existing lots
          <input
            aria-label="Apply a changed multiplier to all existing lots"
            checked={applyToAllLots}
            onChange={(event) => setApplyToAllLots(event.target.checked)}
            role="switch"
            type="checkbox"
          />
        </label>
        <p className="muted">
          When on, saving a new multiplier replaces every lot&apos;s multiplier
          (including ones you set per row) and recalculates selling prices and P&amp;L.
        </p>
        <label>
          Price refresh interval
          <select
            onChange={(event) => setPriceRefreshHours(event.target.value)}
            value={priceRefreshHours}
          >
            <option value="24">24 hours</option>
            <option value="48">48 hours</option>
            <option value="manual">Manual only</option>
          </select>
        </label>
        <label>
          Default condition
          <select
            onChange={(event) => setDefaultCondition(event.target.value)}
            value={defaultCondition}
          >
            <option>NM</option>
            <option>LP</option>
            <option>MP</option>
            <option>HP</option>
            <option>DMG</option>
          </select>
        </label>
        <label>
          Default language
          <select
            onChange={(event) => setDefaultLanguage(event.target.value)}
            value={defaultLanguage}
          >
            <option value="en">EN</option>
            <option value="ja">JP</option>
            <option value="de">DE</option>
            <option value="fr">FR</option>
            <option value="it">IT</option>
            <option value="es">ES</option>
            <option value="pt">PT</option>
            <option value="ru">RU</option>
            <option value="ko">KO</option>
            <option value="zhs">ZHS</option>
            <option value="zht">ZHT</option>
          </select>
        </label>
      </div>

      <div className="panel settings-panel">
        <h2>Condition pricing</h2>
        <p className="muted">
          Percent of the TCGplayer listed median each condition sells for. It
          is applied before the multiplier, and saving recalculates every
          lot&apos;s selling price.
        </p>
        {CONDITION_KEYS.map(([label, key]) => (
          <label key={key}>
            {label} %
            <input
              aria-label={`${label} percent of listed median`}
              inputMode="decimal"
              onChange={(event) =>
                setConditionPct((current) => ({ ...current, [key]: event.target.value }))
              }
              value={conditionPct[key]}
            />
          </label>
        ))}
      </div>

      <div className="panel settings-panel">
        <h2>Appearance and data</h2>
        <label className="setting-switch">
          <Moon size={16} />
          Dark mode
          <input
            aria-label="Dark mode"
            checked={isDarkMode}
            onChange={(event) => setIsDarkMode(event.target.checked)}
            role="switch"
            type="checkbox"
          />
        </label>
        <p className="muted">
          Price source: TCGplayer listed median for each exact print, via
          TCGCSV. Prices update daily around 5am PH time, or press Refresh on
          the inventory page.
        </p>
        {status ? <p className="muted">{status}</p> : null}
        <button className="button button-primary" type="submit">
          Save Settings
        </button>
      </div>
    </form>
  );
}
