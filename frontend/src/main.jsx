import React from "react";
import { createRoot } from "react-dom/client";
const lite = location.pathname.match(/^\/play\/([a-f\d-]{36})$/);
const App = React.lazy(() => (lite ? import("./Lite") : import("./App")));
createRoot(document.getElementById("root")).render(
  <React.Suspense fallback="Memuat…">
    <App id={lite?.[1]} />
  </React.Suspense>,
);
