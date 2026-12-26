import { register } from "node:module"; await import(process.env.WT_URL + "tests/register-alias-loader.mjs"); register("./faithful-loader.mjs", import.meta.url);
