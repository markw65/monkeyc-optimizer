import { bytecodeTests } from "./bytecode.spec";
import { costModelTests } from "./cost-model.spec";
import { deadStoreTests } from "./dead-store.spec";
import { lookupExlusionTests } from "./lookup.spec";
import { typeTests } from "./types.spec";

describe("MonkeyC Optimizer Tests", () => {
  describe("Lookup rules with exclusions", lookupExlusionTests);
  describe("Types tests", typeTests);
  describe("Dead store tests", deadStoreTests);
  describe("PRE cost model tests", costModelTests);
});

describe("Post Build Optimizer Tests", () => {
  describe("Byte code tests", bytecodeTests);
});
