// 在背景執行緒蓋花園，網頁才不會卡住。
import { buildWorld } from './world.js';
import { buildCast, transferables } from './cast.js';

const result = { world: buildWorld(), cast: buildCast() };
postMessage(result, [...new Set(transferables(result))]);
