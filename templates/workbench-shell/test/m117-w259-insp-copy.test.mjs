import test from 'node:test';
import assert from 'node:assert/strict';

import { readFrontendFile } from './helpers/frontend-sources.mjs';

const JS = readFrontendFile('views/inspirations.js');

test('W259: 整理图文徽标不再误称「深度看片整理」/「关联整理」，列表按钮明确为「发起深度看片」', () => {
  assert.equal(/深度看片整理/.test(JS), false, '整理图文不是深度看片的产物，不能叫深度看片整理');
  assert.equal(/关联整理/.test(JS), false, '改用统一的 整理图文 N/M 徽标');
  assert.match(JS, /整理图文 \$\{idx \+ 1\}\/\$\{wikiDocs\.length\}/, '徽标统一为 整理图文 N/M');
  assert.match(JS, /text: '发起深度看片'/, '列表按钮写明动作：发起深度看片（= 还没深看，点了才提交）');
});
