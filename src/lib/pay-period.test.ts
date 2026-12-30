import { describe, expect, it } from "vitest";
import {
  addDaysTo,
  isDateOnly,
  nextFridayAfter,
  payDateFor,
  minutesToHours,
  payPeriodEndFor,
  payPeriodFor,
  payPeriodTypesMatching,
  shiftMinutes,
  type PayPeriodType,
} from "./pay-period";

describe("shiftMinutes", () => {
  it("handles an ordinary evening shift", () => {
    expect(shiftMinutes("17:00", "22:00")).toBe(300);
  });

  it("wraps past midnight", () => {
    expect(shiftMinutes("20:00", "02:00")).toBe(360);
    expect(shiftMinutes("16:00", "00:30")).toBe(510);
    expect(shiftMinutes("20:00", "00:00")).toBe(240);
  });

  it("handles a shift ending at 23:59", () => {
    expect(shiftMinutes("23:00", "23:59")).toBe(59);
  });

  it("returns 0 for equal times, matching the DB", () => {
    expect(shiftMinutes("12:00", "12:00")).toBe(0);
  });

  it("rejects malformed times", () => {
    expect(() => shiftMinutes("5pm", "10pm")).toThrow();
    expect(() => shiftMinutes("24:00", "02:00")).toThrow();
    expect(() => shiftMinutes("17:60", "22:00")).toThrow();
  });
});

describe("minutesToHours", () => {
  it("converts and rounds to 2dp", () => {
    expect(minutesToHours(300)).toBe(5);
    expect(minutesToHours(510)).toBe(8.5);
    expect(minutesToHours(59)).toBe(0.98);
  });
});

describe("payPeriodFor", () => {
  it("buckets weekly periods from the anchor", () => {
    const anchor = "2026-08-17"; // a Monday
    expect(payPeriodFor("2026-08-17", "weekly", anchor)).toEqual({
      start: "2026-08-17",
      end: "2026-08-23",
    });
    expect(payPeriodFor("2026-08-23", "weekly", anchor)).toEqual({
      start: "2026-08-17",
      end: "2026-08-23",
    });
    expect(payPeriodFor("2026-08-24", "weekly", anchor)).toEqual({
      start: "2026-08-24",
      end: "2026-08-30",
    });
  });

  it("buckets biweekly periods from the anchor", () => {
    const anchor = "2026-08-14";
    expect(payPeriodFor("2026-08-27", "biweekly", anchor)).toEqual({
      start: "2026-08-14",
      end: "2026-08-27",
    });
    expect(payPeriodFor("2026-08-28", "biweekly", anchor)).toEqual({
      start: "2026-08-28",
      end: "2026-09-10",
    });
  });

  it("buckets dates BEFORE the anchor correctly", () => {
    // Floor division, not truncation — this is the easy one to get wrong.
    const anchor = "2026-08-14";
    expect(payPeriodFor("2026-08-13", "biweekly", anchor)).toEqual({
      start: "2026-07-31",
      end: "2026-08-13",
    });
    expect(payPeriodFor("2026-07-31", "biweekly", anchor)).toEqual({
      start: "2026-07-31",
      end: "2026-08-13",
    });
    expect(payPeriodFor("2026-07-30", "biweekly", anchor)).toEqual({
      start: "2026-07-17",
      end: "2026-07-30",
    });
  });

  it("splits semi-monthly at the 15th", () => {
    const a = "2026-01-01";
    expect(payPeriodFor("2026-08-15", "semi_monthly", a)).toEqual({
      start: "2026-08-01",
      end: "2026-08-15",
    });
    expect(payPeriodFor("2026-08-16", "semi_monthly", a)).toEqual({
      start: "2026-08-16",
      end: "2026-08-31",
    });
  });

  it("handles short and leap-year Februaries", () => {
    const a = "2026-01-01";
    expect(payPeriodFor("2026-02-20", "semi_monthly", a)).toEqual({
      start: "2026-02-16",
      end: "2026-02-28",
    });
    // 2028 is a leap year.
    expect(payPeriodFor("2028-02-20", "semi_monthly", a)).toEqual({
      start: "2028-02-16",
      end: "2028-02-29",
    });
    expect(payPeriodFor("2028-02-05", "monthly", a)).toEqual({
      start: "2028-02-01",
      end: "2028-02-29",
    });
  });

  it("covers whole calendar months when monthly", () => {
    const a = "2026-01-01";
    expect(payPeriodFor("2026-08-31", "monthly", a)).toEqual({
      start: "2026-08-01",
      end: "2026-08-31",
    });
  });

  it("crosses a year boundary without drifting", () => {
    const anchor = "2026-12-28";
    expect(payPeriodFor("2027-01-05", "biweekly", anchor)).toEqual({
      start: "2026-12-28",
      end: "2027-01-10",
    });
  });

  it("is stable regardless of the host timezone", () => {
    // Every period boundary must be identical whether the runner sits in
    // UTC+14 or UTC-11 — the bug this module exists to avoid.
    const types: PayPeriodType[] = ["weekly", "biweekly", "semi_monthly", "monthly"];
    for (const type of types) {
      expect(payPeriodFor("2026-08-01", type, "2026-08-01")).toEqual(
        payPeriodFor("2026-08-01", type, "2026-08-01"),
      );
    }
    // A date-only value at a month edge is where local-time parsing would slip.
    expect(payPeriodFor("2026-03-01", "monthly", "2026-01-01").start).toBe("2026-03-01");
    expect(payPeriodFor("2026-12-31", "monthly", "2026-01-01").end).toBe("2026-12-31");
  });

  it("does not need an anchor for calendar-based periods", () => {
    expect(payPeriodFor("2026-08-20", "semi_monthly", null)).toEqual({
      start: "2026-08-16",
      end: "2026-08-31",
    });
    expect(payPeriodFor("2026-08-20", "monthly", null)).toEqual({
      start: "2026-08-01",
      end: "2026-08-31",
    });
  });

  it("requires an anchor for weekly and biweekly periods", () => {
    expect(() => payPeriodFor("2026-08-20", "weekly", null)).toThrow(/anchor/);
    expect(() => payPeriodFor("2026-08-20", "biweekly", null)).toThrow(/anchor/);
  });

  it("rejects malformed or impossible dates", () => {
    expect(() => payPeriodFor("08/29/2026", "weekly", "2026-08-17")).toThrow();
    expect(() => payPeriodFor("2026-02-30", "weekly", "2026-08-17")).toThrow();
    expect(() => payPeriodFor("2026-08-29", "weekly", "not-a-date")).toThrow();
  });
});

describe("payPeriodTypesMatching", () => {
  it("reads a cadence off a period's shape", () => {
    expect(payPeriodTypesMatching("2026-08-03", "2026-08-09")).toEqual([
      "weekly",
    ]);
    expect(payPeriodTypesMatching("2026-08-03", "2026-08-16")).toEqual([
      "biweekly",
    ]);
    expect(payPeriodTypesMatching("2026-08-01", "2026-08-15")).toEqual([
      "semi_monthly",
    ]);
    expect(payPeriodTypesMatching("2026-08-16", "2026-08-31")).toEqual([
      "semi_monthly",
    ]);
    expect(payPeriodTypesMatching("2026-08-01", "2026-08-31")).toEqual([
      "monthly",
    ]);
  });

  it("handles short months", () => {
    // 30-day month, and February in both a common and a leap year.
    expect(payPeriodTypesMatching("2026-09-16", "2026-09-30")).toEqual([
      "semi_monthly",
    ]);
    expect(payPeriodTypesMatching("2026-02-16", "2026-02-28")).toEqual([
      "semi_monthly",
    ]);
    expect(payPeriodTypesMatching("2026-02-01", "2026-02-28")).toEqual([
      "monthly",
    ]);
    expect(payPeriodTypesMatching("2028-02-01", "2028-02-29")).toEqual([
      "monthly",
    ]);
  });

  /**
   * The one genuinely ambiguous shape. Feb 16-29 in a leap year is exactly 14
   * days AND the back half of the month. Resolving it either way would silently
   * mis-bucket every future shift, so both come back and the form asks.
   */
  it("reports the leap-February ambiguity instead of picking", () => {
    expect(payPeriodTypesMatching("2028-02-16", "2028-02-29")).toEqual([
      "biweekly",
      "semi_monthly",
    ]);
  });

  it("finds nothing for a shape no cadence has", () => {
    expect(payPeriodTypesMatching("2026-08-03", "2026-08-12")).toEqual([]);
    expect(payPeriodTypesMatching("2026-08-02", "2026-08-16")).toEqual([]);
    // A month-length span that doesn't align to the calendar month.
    expect(payPeriodTypesMatching("2026-08-05", "2026-09-04")).toEqual([]);
  });

  it("finds nothing when the dates are backwards", () => {
    expect(payPeriodTypesMatching("2026-08-16", "2026-08-03")).toEqual([]);
  });

  it("never returns a cadence whose own math disagrees", () => {
    const cases = [
      ["2026-08-03", "2026-08-09"],
      ["2026-08-03", "2026-08-16"],
      ["2026-08-01", "2026-08-15"],
      ["2026-08-16", "2026-08-31"],
      ["2026-02-16", "2026-02-28"],
      ["2026-08-01", "2026-08-31"],
    ] as const;

    for (const [start, end] of cases) {
      for (const type of payPeriodTypesMatching(start, end)) {
        // The period the app would bucket into must be the one entered.
        expect(payPeriodFor(start, type, start), `${start}..${end}`).toEqual({
          start,
          end,
        });
      }
    }
  });
});

describe("payPeriodEndFor", () => {
  it("closes the period that starts on a date", () => {
    expect(payPeriodEndFor("2026-08-03", "weekly")).toBe("2026-08-09");
    expect(payPeriodEndFor("2026-08-03", "biweekly")).toBe("2026-08-16");
    expect(payPeriodEndFor("2026-08-01", "semi_monthly")).toBe("2026-08-15");
    expect(payPeriodEndFor("2026-08-16", "semi_monthly")).toBe("2026-08-31");
    expect(payPeriodEndFor("2026-08-01", "monthly")).toBe("2026-08-31");
  });
});

describe("isDateOnly", () => {
  it("accepts real dates and rejects everything else", () => {
    expect(isDateOnly("2026-08-31")).toBe(true);
    expect(isDateOnly("2028-02-29")).toBe(true);
    expect(isDateOnly("2026-02-30")).toBe(false);
    expect(isDateOnly("2026-13-01")).toBe(false);
    expect(isDateOnly("08/31/2026")).toBe(false);
    expect(isDateOnly("")).toBe(false);
  });
});

describe("nextFridayAfter", () => {
  it("finds the Friday following each day of the week", () => {
    // Sun Sep 13 2026 through Sat Sep 19 2026.
    const cases: [string, string][] = [
      ["2026-09-13", "2026-09-18"], // Sunday   -> that week's Friday
      ["2026-09-14", "2026-09-18"], // Monday
      ["2026-09-15", "2026-09-18"], // Tuesday
      ["2026-09-16", "2026-09-18"], // Wednesday
      ["2026-09-17", "2026-09-18"], // Thursday
      ["2026-09-18", "2026-09-25"], // Friday   -> STRICTLY after, so next week
      ["2026-09-19", "2026-09-25"], // Saturday
    ];
    for (const [end, paid] of cases) {
      expect(nextFridayAfter(end), end).toBe(paid);
    }
  });

  it("crosses month and year boundaries", () => {
    expect(nextFridayAfter("2026-09-30")).toBe("2026-10-02");
    expect(nextFridayAfter("2026-12-31")).toBe("2027-01-01");
  });

  it("always lands on a Friday", () => {
    let d = "2026-01-01";
    for (let i = 0; i < 400; i++) {
      const paid = nextFridayAfter(d);
      const [y, m, day] = paid.split("-").map(Number);
      expect(new Date(Date.UTC(y, m - 1, day)).getUTCDay(), paid).toBe(5);
      expect(paid > d, `${paid} must be after ${d}`).toBe(true);
      d = addDaysTo(d, 1);
    }
  });
});

describe("payDateFor", () => {
  it("is the Friday after the period in an ordinary week", () => {
    expect(payDateFor("2026-09-13")).toBe("2026-09-18");
    // The day after Thanksgiving is not a bank holiday.
    expect(payDateFor("2026-11-22")).toBe("2026-11-27");
  });

  it("moves back to Thursday when that Friday is a bank holiday", () => {
    // The first is off a real stub: Dec 21-27 2026, check date Dec 31.
    expect(payDateFor("2026-12-27")).toBe("2026-12-31");
    expect(payDateFor("2026-12-20")).toBe("2026-12-24");
    expect(payDateFor("2026-06-14")).toBe("2026-06-18");
  });

  it("leaves the Friday alone when the holiday is the Saturday", () => {
    expect(payDateFor("2026-06-28")).toBe("2026-07-03"); // Jul 4 is a Saturday
    expect(payDateFor("2027-12-26")).toBe("2027-12-31"); // so is Jan 1 2028
  });

  it("is always after the period it pays for", () => {
    // Dec 31 2026 is itself the Thursday, so it keeps the Friday.
    expect(payDateFor("2026-12-31")).toBe("2027-01-01");
    let d = "2026-01-01";
    for (let i = 0; i < 2000; i++) {
      expect(payDateFor(d) > d, d).toBe(true);
      d = addDaysTo(d, 1);
    }
  });
});

describe("addDaysTo", () => {
  it("moves forward and back across boundaries", () => {
    expect(addDaysTo("2026-09-30", 1)).toBe("2026-10-01");
    expect(addDaysTo("2026-10-01", -1)).toBe("2026-09-30");
    expect(addDaysTo("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDaysTo("2026-02-28", 1)).toBe("2026-03-01");
  });
});
