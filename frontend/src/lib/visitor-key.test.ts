import { expect, it } from "vite-plus/test";
import { visitorKey } from "./visitor-key";

it("counts an IPv6 connection once, whichever of its addresses it uses", () => {
  expect(visitorKey("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
  expect(visitorKey("2001:0DB8:0001:0002:ffff:1:2:3")).toBe("2001:db8:1:2::/64");
  expect(visitorKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
  expect(visitorKey("2001:db8:1:3::1")).not.toBe(visitorKey("2001:db8:1:2::1"));
});

it("leaves an IPv4 address, or anything else, as it is", () => {
  expect(visitorKey("203.0.113.9")).toBe("203.0.113.9");
  expect(visitorKey("local")).toBe("local");
});
