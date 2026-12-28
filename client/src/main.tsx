import { installControlAuth } from "./control-auth";
import { spaceQueryClient } from "./local-client";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";
import "./app-layout.css";
import "./execution.css";
import "./workbench-motion.css";
import "./paper-depth.css";

installControlAuth();

const rootEl = document.querySelector<HTMLElement>("[data-director-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

// 本地查询缓存通过动作响应与 SSE 更新；移动设备安全区由本地样式负责。
createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={spaceQueryClient}>
      <div className="director-root">
        <App />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
