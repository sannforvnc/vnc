import React from "react";
function apply() {
  const root = document.documentElement;
  const theme = localStorage.getItem("zeta-theme") || "auto";
  const power = localStorage.getItem("zeta-power") || "auto";
  const weak =
    navigator.hardwareConcurrency <= 4 || navigator.deviceMemory <= 2;
  root.dataset.scheme =
    theme === "auto"
      ? matchMedia("(prefers-color-scheme: light)").matches
        ? "light"
        : "dark"
      : theme;
  root.dataset.economy = String(power === "save" || (power === "auto" && weak));
}
matchMedia("(prefers-color-scheme: light)").addEventListener("change", apply);
apply();
export default function Appearance() {
  return (
    <article className="group">
      <h3>Tampilan perangkat</h3>
      {[
        [
          "zeta-theme",
          "Warna",
          [
            ["auto", "Otomatis"],
            ["dark", "Gelap"],
            ["light", "Terang"],
            ["account", "Tema akun"],
          ],
        ],
        [
          "zeta-power",
          "Efek kaca",
          [
            ["auto", "Otomatis"],
            ["save", "Hemat"],
            ["full", "Normal"],
          ],
        ],
      ].map(([key, label, choices]) => (
        <label key={key}>
          {label}
          <select
            defaultValue={localStorage.getItem(key) || "auto"}
            onChange={(e) => {
              localStorage.setItem(key, e.target.value);
              apply();
            }}
          >
            {choices.map(([v, l]) => (
              <option value={v} key={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      ))}
    </article>
  );
}
