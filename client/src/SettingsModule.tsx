import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { usePreferences, usePreferenceMutation } from "./preferences";
import { DEFAULT_PREFERENCES, type Preferences } from "../../shared/preferences";

type Health = {
  status: string;
  database: string;
  port: number;
  integrations: Record<string, string>;
};
export function SettingsModule({
  onData,
  onLogs,
  embedded = false,
  reviewOnly = false,
}: {
  onData?: () => void;
  onLogs?: () => void;
  embedded?: boolean;
  reviewOnly?: boolean;
}) {
  const {
    preferences: storedPreferences,
    isPending,
    isError,
  } = usePreferences();
  const [pendingChanges, setPendingChanges] = useState<Partial<Preferences>>(
    {},
  );
  const preferences = { ...storedPreferences, ...pendingChanges };
  useEffect(() => {
    setPendingChanges((current) => {
      const entries = Object.entries(current) as [
        keyof Preferences,
        Preferences[keyof Preferences],
      ][];
      const remaining = entries.filter(
        ([key, value]) => storedPreferences[key] !== value,
      );
      return remaining.length === entries.length
        ? current
        : (Object.fromEntries(remaining) as Partial<Preferences>);
    });
  }, [storedPreferences]);
  const change = usePreferenceMutation();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const health = useQuery({
    queryKey: ["local-health"],
    enabled: !reviewOnly,
    queryFn: async (): Promise<Health> => {
      const response = await fetch("/api/health");
      if (!response.ok) throw new Error("本地服务状态读取失败");
      return response.json() as Promise<Health>;
    },
  });
  const backup = useMutation({
    mutationFn: async (): Promise<{ filename: string; path: string }> => {
      const response = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const result = (await response.json()) as {
        ok: boolean;
        error?: string;
        filename: string;
        path: string;
      };
      if (!response.ok || !result.ok)
        throw new Error(result.error || "备份失败");
      return result;
    },
    onSuccess: (result) => {
      setError("");
      setNotice(`已备份：${result.path}`);
    },
    onError: (e) => setError(String(e)),
  });
  const syncPackage = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/source-sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!response.ok) throw new Error((await response.json()).error || "同步包导出失败");
      const filename = response.headers.get("Content-Disposition")?.match(/filename="(director-source-[a-f0-9]{12}\.zip)"/)?.[1];
      if (!filename) throw new Error("同步包文件名无效");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
    onSuccess: () => { setError(""); setNotice("已开始下载源码同步包。"); },
    onError: e => { setNotice(""); setError(e.message); },
  });
  const reset = useMutation({
    mutationFn: () => api.resetPreferences({}),
    onSuccess: (result) => {
      setPendingChanges({});
      queryClient.setQueryData(["preferences"], result);
      setNotice("已恢复默认界面和审片设置，项目数据保留。");
    },
  });
  const save = (patch: Parameters<typeof change.mutate>[0]) => {
    setPendingChanges((current) => ({ ...current, ...patch }));
    change.mutate(patch, {
      onSuccess: () => {
        setError("");
        setNotice("设置已保存。");
      },
      onError: (e) => {
        setPendingChanges((current) => {
          const next = { ...current };
          for (const key of Object.keys(patch))
            delete next[key as keyof Preferences];
          return next;
        });
        setError(String(e));
      },
    });
  };
  const busy = change.isPending || isPending;
  return (
    <div className="settings-page">
      {!embedded ? (
        <header className="page-heading">
          <span className="page-eyebrow">PREFERENCES</span>
          <h2>设置</h2>
          <p>让工作台更适合你的查看和审片习惯。更改会自动保存。</p>
        </header>
      ) : (
        <h2 className="sr-only">{reviewOnly ? "审片偏好" : "常规设置"}</h2>
      )}
      {isError ? (
        <p role="alert" className="settings-error">
          设置读取失败，请刷新重试。
        </p>
      ) : null}
      <div className="settings-grid">
        <section className="settings-card">
          <h3>工作台布局</h3>
          <label className="settings-row"><span><strong>批次与素材栏</strong><small>自动模式在宽屏展开，窄屏收起。</small></span><select aria-label="批次与素材栏" disabled={busy} value={preferences.studio_library} onChange={event => save({studio_library:event.target.value as Preferences["studio_library"]})}><option value="auto">自动适配</option><option value="show">始终展开</option><option value="hide">默认收起</option></select></label>
          <label className="settings-row"><span><strong>显示批注面板</strong><small>新增批注时会自动展开。</small></span><input aria-label="显示批注面板" type="checkbox" disabled={busy} checked={preferences.studio_inspector} onChange={event => save({studio_inspector:event.target.checked})}/></label>
          <label className="settings-row"><span><strong>显示时间轴缩略图</strong><small>从视频等距抽帧，点击缩略图可跳转。</small></span><input aria-label="显示时间轴缩略图" type="checkbox" disabled={busy} checked={preferences.studio_filmstrip} onChange={event => save({studio_filmstrip:event.target.checked})}/></label>
          <label className="settings-row"><span><strong>显示所有批次轨道</strong><small>关闭时只显示当前选中批次。</small></span><input aria-label="显示所有批次轨道" type="checkbox" disabled={busy} checked={preferences.studio_all_batches} onChange={event => save({studio_all_batches:event.target.checked})}/></label>
          <button type="button" className="app-button" disabled={busy} onClick={() => save({studio_library:DEFAULT_PREFERENCES.studio_library,studio_inspector:DEFAULT_PREFERENCES.studio_inspector,studio_filmstrip:DEFAULT_PREFERENCES.studio_filmstrip,studio_all_batches:DEFAULT_PREFERENCES.studio_all_batches})}>恢复默认工作台布局</button>
        </section>
        {!reviewOnly ? <section className="settings-card">
          <h3>外观与布局</h3>
          <label className="settings-row">
            <span>
              <strong>配色</strong>
              <small>切换界面的配色方案，与主题（浅/深色）分开设置。</small>
            </span>
            <select
              aria-label="界面配色"
              disabled={busy}
              value={preferences.palette}
              onChange={(event) =>
                save({ palette: event.target.value as typeof preferences.palette })
              }
            >
              <option value="porcelain">青瓷（默认）</option>
              <option value="inkroom">朱墨</option>
            </select>
          </label>
          <label className="settings-row">
            <span>
              <strong>主题</strong>
              <small>审片画布保持深色，便于观察画面。</small>
            </span>
            <select
              aria-label="界面主题"
              disabled={busy}
              value={preferences.theme}
              onChange={(event) =>
                save({ theme: event.target.value as typeof preferences.theme })
              }
            >
              <option value="system">跟随系统</option>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
          </label>
          <label className="settings-row">
            <span>
              <strong>界面密度</strong>
              <small>调整页面留白和面板间距。</small>
            </span>
            <select
              aria-label="界面密度"
              disabled={busy}
              value={preferences.density}
              onChange={(event) =>
                save({
                  density: event.target.value as typeof preferences.density,
                })
              }
            >
              <option value="comfortable">舒适</option>
              <option value="compact">紧凑</option>
            </select>
          </label>
          <label className="settings-row">
            <span>
              <strong>默认入口</strong>
              <small>没有指定页面时，从这里开始。</small>
            </span>
            <select
              aria-label="默认入口"
              disabled={busy}
              value={preferences.start_page}
              onChange={(event) =>
                save({
                  start_page: event.target
                    .value as typeof preferences.start_page,
                })
              }
            >
              <option value="overview">创作总览</option>
              <option value="projects">创作项目</option>
              <option value="runs">执行与审片</option>
            </select>
          </label>
        </section> : null}
        <section className="settings-card">
          <h3>审片默认选项</h3>
          <label className="settings-row">
            <span>
              <strong>视频默认静音</strong>
              <small>预览时仍可单独打开声音。</small>
            </span>
            <input
              aria-label="视频默认静音"
              type="checkbox"
              disabled={busy}
              checked={preferences.review_muted}
              onChange={(event) => save({ review_muted: event.target.checked })}
            />
          </label>
          <label className="settings-row">
            <span>
              <strong>播放速度</strong>
              <small>逐帧定位继续使用项目原帧率。</small>
            </span>
            <select
              aria-label="默认播放速度"
              disabled={busy}
              value={preferences.review_rate}
              onChange={(event) =>
                save({
                  review_rate: Number(
                    event.target.value,
                  ) as typeof preferences.review_rate,
                })
              }
            >
              {[0.5, 1, 1.5, 2].map((rate) => (
                <option key={rate} value={rate}>
                  {rate}×
                </option>
              ))}
            </select>
          </label>
          <label className="settings-row">
            <span>
              <strong>显示画面与时间轴标记</strong>
            </span>
            <input
              aria-label="默认显示批注标记"
              type="checkbox"
              disabled={busy}
              checked={preferences.show_markers}
              onChange={(event) => save({ show_markers: event.target.checked })}
            />
          </label>
          <label className="settings-row">
            <span>
              <strong>默认包含已解决批注</strong>
              <small>关闭后仍可从筛选器查看历史。</small>
            </span>
            <input
              aria-label="默认显示已解决批注"
              type="checkbox"
              disabled={busy}
              checked={preferences.show_resolved}
              onChange={(event) =>
                save({ show_resolved: event.target.checked })
              }
            />
          </label>
        </section>
        {!reviewOnly ? <section className="settings-card">
          <h3>本机存储与备份</h3>
          <p className="settings-service">
            <span className="service-dot" />
            {health.data?.status === "ready"
              ? "本机服务运行中"
              : "正在读取服务状态"}
          </p>
          <dl className="settings-storage">
            <dt>数据位置</dt>
            <dd>{health.data?.database ?? "读取中…"}</dd>
            <dt>备份方式</dt>
            <dd>保存在数据目录下的 backups 文件夹；导入覆盖前也会自动备份。</dd>
          </dl>
          <div className="settings-actions">
            <button
              type="button"
              className="app-button is-primary"
              disabled={backup.isPending}
              onClick={() => backup.mutate()}
            >
              {backup.isPending ? "正在备份…" : "立即备份"}
            </button>
            <button type="button" className="app-button" onClick={onData}>
              打开数据管理
            </button>
            {onLogs ? (
              <button type="button" className="app-button" onClick={onLogs}>
                查看日志
              </button>
            ) : null}
          </div>
          <button type="button" className="app-button" disabled={syncPackage.isPending} onClick={() => syncPackage.mutate()}>
            {syncPackage.isPending ? "正在打包…" : "导出同步包"}
          </button>
          <p className="settings-note">同步包只取当前 Git 提交中的源码及内置结构，不含未提交改动、项目数据、素材和成片。</p>
          <p className="settings-note">
            导出、恢复和运行记录可在设置下的数据管理与日志子页操作。
          </p>
        </section> : null}
        <section className="settings-card">
          <h3>审片快捷键</h3>
          <dl className="shortcut-list">
            <div>
              <dt>方向键 ← / →</dt>
              <dd>前后移动一帧</dd>
            </div>
            <div>
              <dt>Shift ＋ ← / →</dt>
              <dd>移动十帧</dd>
            </div>
            <div>
              <dt>空格</dt>
              <dd>在审片空白区播放或暂停视频</dd>
            </div>
            <div>
              <dt>Home / End</dt>
              <dd>标尺上定位首帧或末帧</dd>
            </div>
            <div>
              <dt>画面标记时方向键、回车</dt>
              <dd>移动十字、确认落点</dd>
            </div>
            <div>
              <dt>Esc</dt>
              <dd>退出全屏审片</dd>
            </div>
          </dl>
        </section>
      </div>
      {!reviewOnly ? <footer className="settings-footer">
        <button
          type="button"
          className="app-button"
          disabled={busy || reset.isPending}
          onClick={() => reset.mutate()}
        >
          恢复默认设置
        </button>
        <span>仅恢复界面与审片偏好。</span>
      </footer> : null}
      <p role="status" className="settings-notice">
        {notice}
      </p>
      {error || change.error || reset.error ? (
        <p role="alert" className="settings-error">
          {error || String(change.error || reset.error)}
        </p>
      ) : null}
    </div>
  );
}
