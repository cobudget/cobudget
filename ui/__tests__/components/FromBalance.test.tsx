import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import FromBalance from "components/Bucket/ContributeModal/FromBalance";

const contribute = vi.fn().mockResolvedValue({});

vi.mock("components/Icons", () => ({ LoaderIcon: () => null }));
vi.mock("components/Wysiwyg", () => ({ default: () => null }));
vi.mock("urql", async () => ({
  ...(await vi.importActual("urql")),
  useMutation: () => [{ fetching: false }, contribute],
}));

function renderForm({
  limit = 43500,
  contributed = 10000,
  balance = 100000,
  goal = 200000,
} = {}) {
  render(
    <FromBalance
      handleClose={vi.fn()}
      currentUser={{ currentCollMember: { balance } }}
      bucket={{
        id: "bucket",
        round: {
          id: "round",
          currency: "SEK",
          maxAmountToBucketPerUser: limit,
        },
        minGoal: goal,
        maxGoal: goal,
        totalContributions: contributed ?? 0,
        totalContributionsFromCurrentMember: contributed,
      }}
    />,
  );
  return screen.getByRole("spinbutton");
}

describe("FromBalance", () => {
  it("only allows the remaining 335 SEK after contributing 100 of 435 SEK", () => {
    const input = renderForm();
    const fund = screen.getByRole("button", { name: "Fund" });

    expect(screen.getByText(/^Max\./)).toHaveTextContent("Max. 335 SEK");
    expect(input).toHaveAttribute("max", "335");

    fireEvent.change(input, { target: { value: "335.01" } });
    expect(input).toBeInvalid();
    expect(fund).toBeDisabled();
    fireEvent.submit(input.closest("form"));
    expect(contribute).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "335" } });
    expect(input).toBeValid();
    expect(fund).toBeEnabled();
    fireEvent.click(fund);
    expect(contribute).toHaveBeenCalledWith({
      roundId: "round",
      bucketId: "bucket",
      amount: 33500,
    });
  });

  it.each([
    ["first contribution", { contributed: null }, "435"],
    ["a smaller balance", { balance: 12550 }, "125.5"],
    ["a smaller remaining goal", { goal: 17525 }, "75.25"],
    ["an exhausted limit", { contributed: 43500 }, "0"],
    ["a limit below prior contributions", { limit: 5000 }, "0"],
  ] as const)(
    "matches the label to the input limit for %s",
    (_, props, max) => {
      const input = renderForm(props);
      expect(screen.getByText(/^Max\./)).toHaveTextContent(`Max. ${max} SEK`);
      expect(input).toHaveAttribute("max", max);
    },
  );

  it.each([null, 0])(
    "respects the balance without a per-member cap (%s)",
    (limit) => {
      const input = renderForm({ limit });
      expect(screen.queryByText(/Max\./)).not.toBeInTheDocument();
      expect(input).toHaveAttribute("max", "1000");
    },
  );
});
