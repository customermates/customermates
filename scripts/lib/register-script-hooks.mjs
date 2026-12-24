import { register } from "node:module";

import "./register-server-only-shim.mjs";

register("./rrule-hook.mjs", import.meta.url);
