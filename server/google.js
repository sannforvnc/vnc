// Bundle for the static Rust portal with the repository's pinned Firebase SDK.
import { initializeApp } from "firebase/app";
import {
  initializeAuth, browserPopupRedirectResolver, GoogleAuthProvider,
  signInWithPopup, inMemoryPersistence, signOut,
} from "firebase/auth";

const button = document.querySelector("#google");
const message = document.querySelector("#google-status");
const {key, domain, project, app} = button.dataset;
const auth = initializeAuth(initializeApp({
  apiKey: key, authDomain: domain, projectId: project, appId: app,
}), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });

button.addEventListener("click", async () => {
  button.disabled = true;
  message.textContent = "Menunggu Google…";
  try {
    const {user} = await signInWithPopup(auth, new GoogleAuthProvider());
    const token = await user.getIdToken();
    await signOut(auth);
    const form = document.createElement("form");
    form.method = "post";
    form.action = "/masuk/google";
    const add = (name, value) => {
      const input = document.createElement("input");
      Object.assign(input, {type:"hidden", name, value});
      form.append(input);
    };
    add("token", token);
    if (document.querySelector("[name=remember]")?.checked) add("remember", "on");
    document.body.append(form);
    form.submit();
  } catch (error) {
    message.textContent = error.code === "auth/popup-closed-by-user" ? "Login dibatalkan."
      : error.code === "auth/popup-blocked" ? "Izinkan pop-up lalu coba lagi."
      : "Google belum bisa dihubungi. Silakan coba lagi.";
    button.disabled = false;
  }
});
