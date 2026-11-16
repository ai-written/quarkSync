// 「4K 出现时自动替换旧版」：一天内的旧版本可替换，超过一天保留
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  downloadRecordKey,
  fileTimestampMs,
  removeLocalLowerQuality,
  shouldUpgradeQuality,
} from '../src/index.js';

const OLD = '牧神记-108-第108话 相逢何必曾相识.mp4';
const NEW = '牧神记-108 4K.mp4';

test('fileTimestampMs：秒/毫秒都兼容，缺失或非法返回 null', () => {
  const sec = 1792487459;
  assert.equal(fileTimestampMs({ created_at: sec }), sec * 1000);
  assert.equal(fileTimestampMs({ updated_at: sec * 1000 }), sec * 1000);
  assert.equal(fileTimestampMs({ mtimeMs: 1234567890123 }), 1234567890123);
  assert.equal(fileTimestampMs({}), null);
  assert.equal(fileTimestampMs({ created_at: 0 }), null);
  assert.equal(fileTimestampMs({ created_at: 'abc' }), null);
});

test('shouldUpgradeQuality：同集新出现更高画质、旧版在窗口内才升级', () => {
  const recent = { file_name: OLD, created_at: Math.floor(Date.now() / 1000) - 3600 };
  const old = { file_name: OLD, created_at: Math.floor(Date.now() / 1000) - 48 * 3600 };

  const up = shouldUpgradeQuality(NEW, [recent], 24);
  assert.equal(up.upgrade, true);
  assert.equal(up.newQuality, 5);
  assert.equal(up.best.file_name, OLD);

  // 超过 24 小时：保留旧版（可能已经看过）
  assert.equal(shouldUpgradeQuality(NEW, [old], 24).upgrade, false);
  // 关闭升级
  assert.equal(shouldUpgradeQuality(NEW, [recent], 0).upgrade, false);
  // 现有已经是 4K / 更高画质：不升级
  assert.equal(shouldUpgradeQuality(NEW, [{ file_name: '牧神记-108 4K.mp4', created_at: Date.now() }], 24).upgrade, false);
  // 时间未知：保守不升级
  assert.equal(shouldUpgradeQuality(NEW, [{ file_name: OLD }], 24).upgrade, false);
  // 不同集：不升级
  assert.equal(shouldUpgradeQuality('牧神记-109 4K.mp4', [recent], 24).upgrade, false);
});

test('removeLocalLowerQuality：删除窗口内的旧低画质同集文件，超期/更高画质不动', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quark-upgrade-'));
  const write = (name, size, ageHours) => {
    const full = path.join(dir, name);
    fs.writeFileSync(full, Buffer.alloc(size, 1));
    if (ageHours) {
      const t = new Date(Date.now() - ageHours * 3600 * 1000);
      fs.utimesSync(full, t, t);
    }
    return full;
  };
  try {
    const recentOld = write(OLD, 100, 1);
    const expiredOld = write('牧神记-108-第108话 另一版.mp4', 100, 48);
    const newFile = write(NEW, 200, 0);
    const better = write('牧神记-108 4K 重制.mp4', 300, 1);
    fs.writeFileSync(path.join(dir, '.downloaded.json'), JSON.stringify({
      [downloadRecordKey(OLD, '')]: true,
    }));

    const r = removeLocalLowerQuality(dir, '', NEW, { hours: 24 });
    assert.deepEqual(r.removed, [OLD]);
    assert.equal(fs.existsSync(recentOld), false);
    assert.equal(fs.existsSync(expiredOld), true);   // 超过 24 小时保留
    assert.equal(fs.existsSync(newFile), true);
    assert.equal(fs.existsSync(better), true);       // 更高画质不删

    const record = JSON.parse(fs.readFileSync(path.join(dir, '.downloaded.json'), 'utf-8'));
    assert.equal(record[downloadRecordKey(OLD, '')], undefined);

    // 关闭窗口：什么都不删
    assert.deepEqual(removeLocalLowerQuality(dir, '', NEW, { hours: 0 }).removed, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
