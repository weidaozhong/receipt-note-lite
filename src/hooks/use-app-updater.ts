import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkForAppUpdate,
  downloadAndInstallAppUpdate,
  getAppVersion,
  isTauriRuntime,
  subscribeUpdateProgress,
} from '../utils/tauri-bridge';

export type UpdateStatus = 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'installing' | 'error';

export interface AppUpdaterState {
  currentVersion: string;
  latestVersion: string | null;
  status: UpdateStatus;
  percent: number | null;
  hasUpdate: boolean;
  checkNow: () => Promise<void>;
  installNow: () => Promise<void>;
}

/**
 * 应用内签名更新状态机：启动 4 秒后静默检查一次，支持手动检查、实时进度下载与自动重启安装
 */
export function useAppUpdater(): AppUpdaterState {
  const [currentVersion, setCurrentVersion] = useState<string>(__APP_VERSION__);
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [status, setStatus] = useState<UpdateStatus>(() => {
    if (typeof window === 'undefined' || isTauriRuntime()) return 'idle';
    const demo = new URLSearchParams(window.location.search).get('demoUpdate');
    if (demo === 'available') return 'available';
    if (demo === 'downloading') return 'downloading';
    if (demo === 'error') return 'error';
    return 'idle';
  });
  const [percent, setPercent] = useState<number | null>(() => {
    if (typeof window === 'undefined' || isTauriRuntime()) return null;
    return new URLSearchParams(window.location.search).get('demoUpdate') === 'downloading' ? 58 : null;
  });
  const busyRef = useRef(false);

  useEffect(() => {
    let active = true;
    void getAppVersion().then((ver) => {
      if (active && ver) setCurrentVersion(ver);
    });

    if (!isTauriRuntime()) {
      const demo = new URLSearchParams(window.location.search).get('demoUpdate');
      if (demo === 'available' || demo === 'downloading') {
        setLatestVersion('1.5.0');
      }
      return () => {
        active = false;
      };
    }

    // 桌面端启动 4 秒后静默检查一次更新，避免拖慢冷启动；静默检查失败不打扰用户
    const timer = window.setTimeout(() => {
      if (busyRef.current) return;
      void checkForAppUpdate()
        .then((info) => {
          if (!active || !info) return;
          setLatestVersion(info.version);
          setStatus('available');
        })
        .catch(() => undefined);
    }, 4000);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void subscribeUpdateProgress((payload) => {
      if (payload.phase === 'installing') {
        setStatus('installing');
        setPercent(100);
      } else {
        setStatus('downloading');
        if (typeof payload.percent === 'number') {
          setPercent(payload.percent);
        }
      }
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const checkNow = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setStatus('checking');
    setPercent(null);
    try {
      const info = await checkForAppUpdate();
      if (info) {
        setLatestVersion(info.version);
        setStatus('available');
      } else {
        setLatestVersion(null);
        setStatus('up-to-date');
      }
    } catch {
      setStatus('error');
    } finally {
      busyRef.current = false;
    }
  }, []);

  const installNow = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setStatus('downloading');
    setPercent(0);
    try {
      await downloadAndInstallAppUpdate();
      // 浏览器预览模式演完后回落为已最新；桌面端已在 Rust 侧自动重启
      if (!isTauriRuntime()) {
        setStatus('up-to-date');
        setLatestVersion(null);
      }
    } catch {
      setStatus('error');
    } finally {
      busyRef.current = false;
    }
  }, []);

  const hasUpdate = status === 'available' || status === 'downloading' || status === 'installing';

  return {
    currentVersion,
    latestVersion,
    status,
    percent,
    hasUpdate,
    checkNow,
    installNow,
  };
}
