export interface GbConfig {
  apiKey: string;
  apiBaseUrl: string;
  customerId: string;
  lang: string;
  platform: 'web' | 'ios' | 'android';
}

declare global {
  interface Window {
    GB_CONFIG?: GbConfig;
    __gbQA: { log: string[]; lastMessage: unknown; pending: string | null; sdk: unknown };
  }
}
