/**
 * 自动生成 tag 的正文 token 门槛检查。
 *
 * 目标是拦截正文截断、模型道歉、短报错等有效叙事内容过短的场景，避免无意义地请求生图 tag API。
 * 统计对象是清洗后的目标正文（不含思维链、自定义清洗标签与时间/旁注标签）。
 */

export type TokenCounter = (str: string, padding?: number) => Promise<number>;

export interface TokenGateResult {
  passed: boolean;
  tokens: number;
  threshold: number;
  source: 'st' | 'estimate';
}

/** 按 UTF-8 字节数估算文本 token 数（ST 分词器不可用时的兜底，与柏宝书同口径）。 */
export function estimateTextTokens(text: string): number {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return 0;
  const bytes = new TextEncoder().encode(trimmed).length;
  return Math.ceil(bytes / 3.35);
}

/** 优先调用 ST 分词器统计正文 token；不可用、报错或返回非正数时回退本地估算。 */
export async function countBodyTokens(
  text: string,
  counter?: TokenCounter | null,
): Promise<{ tokens: number; source: 'st' | 'estimate' }> {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return { tokens: 0, source: 'estimate' };

  if (typeof counter === 'function') {
    try {
      const value = await counter(trimmed);
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return { tokens: Math.floor(value), source: 'st' };
      }
    } catch {
      /* 分词器异常时降级到本地估算，不阻断主流程 */
    }
  }

  return { tokens: estimateTextTokens(trimmed), source: 'estimate' };
}

/** 判定清洗后的正文 token 是否严格大于设定阈值。 */
export async function checkMinBodyTokens(
  text: string,
  threshold: number,
  counter?: TokenCounter | null,
): Promise<TokenGateResult> {
  const minTokens = Math.max(0, Math.floor(Number(threshold) || 0));
  const { tokens, source } = await countBodyTokens(text, counter);
  return {
    passed: tokens > minTokens,
    tokens,
    threshold: minTokens,
    source,
  };
}
