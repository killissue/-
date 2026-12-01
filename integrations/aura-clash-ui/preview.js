import "./aura-clash.js";
globalThis.AuraClash.muted = true;
document.querySelector("aura-slider").addEventListener("change", (event) => {
  document.querySelector("aura-meter").setAttribute("value", String(event.currentTarget.value));
});
