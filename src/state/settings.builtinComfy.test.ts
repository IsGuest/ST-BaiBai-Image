import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getWorkflowPlaceholders } from '@/backends/comfyui';

const mocks = vi.hoisted(() => ({
  context: null as Record<string, any> | null,
}));

vi.mock('@/st/context', () => ({
  getContext: () => mocks.context,
}));

async function hydrate(stored: Record<string, unknown>) {
  mocks.context = {
    extensionSettings: { baibai_image: stored },
    saveSettingsDebounced: vi.fn(),
  };
  const mod = await import('@/state/settings');
  await mod.hydrateSettings();
  return mod;
}

describe('内置 MOSS 提示词与 MOSS漫漫 工作流', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('toastr', { info: vi.fn(), success: vi.fn(), error: vi.fn() });
    vi.stubGlobal('window', { addEventListener: vi.fn(), dispatchEvent: vi.fn() });
  });

  it('内置提示词包含 MOSS插画、MOSS漫画、MOSS漫画·西幻，且不破坏原有默认内置兜底', async () => {
    const {
      BUILTIN_COMFY_COMIC_ID,
      BUILTIN_COMFY_ILLUST_ID,
      BUILTIN_COMFY_PROMPT_SETS,
      BUILTIN_MOSS_COMIC_ID,
      BUILTIN_MOSS_COMIC_WF_ID,
      BUILTIN_MOSS_ILLUST_ID,
      builtinComfyPromptSet,
      isBuiltinComfyPromptSet,
    } = await import('@/state/settings');

    expect(builtinComfyPromptSet('illustration').id).toBe(BUILTIN_COMFY_ILLUST_ID);
    expect(builtinComfyPromptSet('comic').id).toBe(BUILTIN_COMFY_COMIC_ID);

    const mossIllust = BUILTIN_COMFY_PROMPT_SETS.find(p => p.id === BUILTIN_MOSS_ILLUST_ID);
    const mossComic = BUILTIN_COMFY_PROMPT_SETS.find(p => p.id === BUILTIN_MOSS_COMIC_ID);
    const mossComicWf = BUILTIN_COMFY_PROMPT_SETS.find(p => p.id === BUILTIN_MOSS_COMIC_WF_ID);

    expect(mossIllust).toMatchObject({ name: 'MOSS插画', kind: 'illustration', nlOnly: true });
    expect(mossComic).toMatchObject({ name: 'MOSS漫画', kind: 'comic' });
    expect(mossComicWf).toMatchObject({ name: 'MOSS漫画·西幻', kind: 'comic' });

    for (const set of [mossIllust, mossComic, mossComicWf]) {
      expect(set?.spec.trim().length).toBeGreaterThan(100);
      expect(set?.thinking.trim().length).toBeGreaterThan(100);
      expect(isBuiltinComfyPromptSet(set!.id)).toBe(true);
    }
  });

  it('内置 MOSS漫漫 工作流占位符合法，且选中为当前方案时能跨会话保留并解析第一台渠道', async () => {
    const {
      BUILTIN_COMFY_WF_MOSS_MANMAN_ID,
      BUILTIN_COMFY_WORKFLOWS,
      BUILTIN_MOSS_COMIC_ID,
      activeComfyPreset,
      activeComfyPromptSet,
      effectiveComfyConn,
      isBuiltinComfyWorkflow,
      settings,
    } = await hydrate({
      comfyui: {
        servers: [{ id: 'srv_lan', name: '台式机', url: 'http://192.168.1.10:8188' }],
        workflows: [{ id: 'wf_user', name: '默认工作流', workflow: '' }],
        activeWorkflowId: 'builtin_wf_moss_manman',
      },
    });

    const builtinWf = BUILTIN_COMFY_WORKFLOWS.find(w => w.id === BUILTIN_COMFY_WF_MOSS_MANMAN_ID);
    expect(builtinWf).toBeDefined();
    expect(builtinWf).toMatchObject({
      name: 'MOSS漫漫',
      kind: 'comic',
      promptSetId: BUILTIN_MOSS_COMIC_ID,
      portraitSize: '1024×1536',
      landscapeSize: '1776×1184',
    });
    expect(getWorkflowPlaceholders(builtinWf!.workflow)).toEqual(
      expect.arrayContaining(['prompt', 'negative_prompt', 'seed', 'width', 'height']),
    );
    expect(isBuiltinComfyWorkflow(BUILTIN_COMFY_WF_MOSS_MANMAN_ID)).toBe(true);

    expect(settings.comfyui.activeWorkflowId).toBe(BUILTIN_COMFY_WF_MOSS_MANMAN_ID);
    expect(activeComfyPreset().name).toBe('MOSS漫漫');
    expect(activeComfyPromptSet().id).toBe(BUILTIN_MOSS_COMIC_ID);
    expect(effectiveComfyConn()).toMatchObject({
      url: 'http://192.168.1.10:8188',
      portraitSize: '1024×1536',
      landscapeSize: '1776×1184',
    });
  });

  it('内置 MOSS插画 工作流基于 MOSS漫漫 并回退 JSON 特殊拼接', async () => {
    const {
      BUILTIN_COMFY_WF_MOSS_ILLUST_ID,
      BUILTIN_COMFY_WORKFLOWS,
      BUILTIN_MOSS_ILLUST_ID,
      activeComfyPreset,
      activeComfyPromptSet,
      isBuiltinComfyWorkflow,
      settings,
    } = await hydrate({
      comfyui: {
        servers: [{ id: 'srv_lan', name: '台式机', url: 'http://192.168.1.10:8188' }],
        workflows: [{ id: 'wf_user', name: '默认工作流', workflow: '' }],
        activeWorkflowId: 'builtin_wf_moss_illust',
      },
    });

    const illustWf = BUILTIN_COMFY_WORKFLOWS.find(w => w.id === BUILTIN_COMFY_WF_MOSS_ILLUST_ID);
    expect(illustWf).toBeDefined();
    expect(illustWf).toMatchObject({
      name: 'MOSS插画',
      kind: 'illustration',
      promptSetId: BUILTIN_MOSS_ILLUST_ID,
      naturalLanguage: false,
      portraitSize: '1024×1536',
      landscapeSize: '1776×1184',
    });
    const placeholders = getWorkflowPlaceholders(illustWf!.workflow);
    expect(placeholders).toEqual(
      expect.arrayContaining(['prompt', 'negative_prompt', 'seed', 'width', 'height']),
    );
    expect(placeholders).not.toContain('nl');

    const graph = JSON.parse(illustWf!.workflow) as Record<string, any>;
    expect(graph['84']).toBeUndefined();
    expect(graph['85']).toBeUndefined();
    expect(graph['86']).toBeUndefined();
    expect(graph['12']).toMatchObject({
      class_type: 'StringConcatenate',
      inputs: { string_a: ['83', 0], string_b: ['82', 0], delimiter: ', ' },
    });
    expect(graph['14'].inputs.text).toEqual(['12', 0]);
    expect(graph['82'].inputs.value).toBe('%prompt%');
    expect(graph['78'].inputs.text).not.toContain('censored');
    expect(graph['78'].inputs.text).toContain('%negative_prompt%');

    expect(isBuiltinComfyWorkflow(BUILTIN_COMFY_WF_MOSS_ILLUST_ID)).toBe(true);
    expect(settings.comfyui.activeWorkflowId).toBe(BUILTIN_COMFY_WF_MOSS_ILLUST_ID);
    expect(activeComfyPreset().name).toBe('MOSS插画');
    expect(activeComfyPromptSet().id).toBe(BUILTIN_MOSS_ILLUST_ID);
    expect(activeComfyPromptSet().nlOnly).toBe(true);
  });

  it('ComfyPromptSet 归一化保留插画 nlOnly 且对漫画恒强制为 false', async () => {
    const { newComfyPromptSet, settings } = await hydrate({
      comfyui: {
        promptSets: [
          { id: 'ps_illust_nlonly', name: '纯自然语言', kind: 'illustration', spec: 'S', thinking: 'T', nlOnly: true },
          { id: 'ps_illust_legacy', name: '未写默认', kind: 'illustration', spec: 'S', thinking: 'T' },
          { id: 'ps_comic_dirty', name: '脏漫画', kind: 'comic', spec: 'S', thinking: 'T', nlOnly: true },
        ],
      },
    });

    expect(settings.comfyui.promptSets.map(p => ({ id: p.id, nlOnly: p.nlOnly }))).toEqual([
      { id: 'ps_illust_nlonly', nlOnly: true },
      { id: 'ps_illust_legacy', nlOnly: false },
      { id: 'ps_comic_dirty', nlOnly: false },
    ]);
    expect(newComfyPromptSet('illustration', '新插画', true).nlOnly).toBe(true);
    expect(newComfyPromptSet('illustration', '默认插画').nlOnly).toBe(false);
    expect(newComfyPromptSet('comic', '新漫画', true).nlOnly).toBe(false);
  });

  it('用户工作流若冒名占用内置工作流 id 会被重分配，不覆盖内置 MOSS漫漫', async () => {
    const { BUILTIN_COMFY_WF_MOSS_MANMAN_ID, settings } = await hydrate({
      comfyui: {
        workflows: [{ id: 'builtin_wf_moss_manman', name: '冒名方案', workflow: '{}' }],
      },
    });

    expect(settings.comfyui.workflows[0].id).not.toBe(BUILTIN_COMFY_WF_MOSS_MANMAN_ID);
  });
});
