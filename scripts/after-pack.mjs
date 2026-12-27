// electron-builder afterPack hook: populates the portable user-data layout next to the .exe
// (empty models/, characters/, memory/, config/, LICENSE notices, and 使用说明.txt).
// NOTE: Flandre model assets are NOT bundled due to MODEL_LICENSE.md (no redistribution).
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default async function afterPack(context) {
  const appOutDir = context.appOutDir;
  const projectDir = context.packager.projectDir;

  // Create writable portable user-data directories alongside the executable
  for (const rel of ['models', 'characters', 'memory', 'memory/shared', 'memory/characters', 'config']) {
    mkdirSync(join(appOutDir, rel), { recursive: true });
  }

  // Include required license & third-party notice files in the portable release
  for (const doc of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    const src = join(projectDir, doc);
    if (existsSync(src)) {
      cpSync(src, join(appOutDir, doc), { force: true });
    }
  }
  const srcModelLicense = join(projectDir, 'models', 'flandre', 'MODEL_LICENSE.md');
  if (existsSync(srcModelLicense)) {
    cpSync(srcModelLicense, join(appOutDir, 'MODEL_LICENSE.md'), { force: true });
  }

  // Seed default character config files (text/markdown only, no model images)
  const srcChars = join(projectDir, 'characters');
  for (const file of ['flandre.json', 'flandre.persona.md', '_template.json']) {
    const src = join(srcChars, file);
    if (existsSync(src)) {
      cpSync(src, join(appOutDir, 'characters', file), { force: true });
    }
  }

  // Write end-user portable guide crediting original authors and linking official model release
  const readme = [
    'Layered Avatar Studio v1.0.0 · 绿色便携版',
    '==========================================',
    '',
    '上游原项目主页（Layered Avatar Studio）：',
    'https://github.com/ushifuton/layered-avatar-studio',
    '',
    '基础引擎与口型解析来源（MIT License）：',
    '- mesh-avatar-studio: https://github.com/shinshin86/mesh-avatar-studio',
    '- Keshin2D: https://github.com/rotejin/Keshin2D',
    '（详见同目录 LICENSE 与 THIRD_PARTY_NOTICES.md）',
    '',
    '【重要：关于芙兰朵露示例模型】',
    '遵循原作者模型许可条款（MODEL_LICENSE.md，禁止二次分发），',
    '本发行包未内置任何芙兰朵露模型图片、原画或背景素材。',
    '',
    '获取方式（任选其一）：',
    '1. 首次启动软件时，在「导入模型」引导弹窗中阅读并同意 MODEL_LICENSE.md，',
    '   点击一键从原作者官方 Release 下载并自动导入。',
    '2. 手动前往原作者官方 Releases 下载 flandre-model.zip 后拖入软件导入：',
    '   https://github.com/ushifuton/layered-avatar-studio/releases/latest',
    '',
    '模型条款摘要（完整条款请查阅同目录 MODEL_LICENSE.md）：',
    '- 原作：東方Project（上海アリス幻樂団） / 模型制作：Tenshi Hinanawi',
    '- 仅限个人非商业使用、本地体验与个人非商用直播/视频',
    '- 禁止商用、禁止二次分发（含修改版）、禁止用于 AI / 机器学习训练',
    '',
    '【快速开始】',
    '1. 无需安装 Node.js 或 Python，直接双击 LayeredAvatarStudio.exe 启动。',
    '2. 在「AI 引擎设置」中可选择本地 CLI Agent 或 OpenAI 兼容直连 API。',
    '3. 点击窗口右上角 × 会最小化到系统托盘；如需彻底退出，请右键托盘图标选择「退出程序」。',
    '',
    '【目录说明（升级软件时保留这些文件夹即可不丢数据）】',
    '- models/      ：角色模型目录，可在此放入新模型或通过界面导入 ZIP 模型包',
    '- characters/  ：角色配置与人设文件（.json / .persona.md）',
    '- memory/      ：长期记忆与聊天记录',
    '- config/      ：本地设置与 API Key（harness.local.json / studio-settings.local.json）',
    '',
  ].join('\r\n');
  writeFileSync(join(appOutDir, '使用说明.txt'), readme, 'utf8');
  console.log('[afterPack] wrote clean portable layout (no bundled model assets) and 使用说明.txt');
}
