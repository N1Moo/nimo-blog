// 运行时环境变量读取。通过 globalThis 间接访问，避免在无 Node 类型定义的构建环境下报 process 未定义。
// Astro dev/build 会把 .env 内容注入 import.meta.env，这里同时检查两处。
const envOf = (): Record<string, string | undefined> => {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return { ...(metaEnv ?? {}), ...(proc?.env ?? {}) };
};

export const readEnv = (name: string): string => envOf()[name] ?? "";
