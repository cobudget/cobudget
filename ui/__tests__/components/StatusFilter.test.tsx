import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import StatusFilter from "components/Filterbar/StatusFilter";

it("lets members select partially funded buckets separately from funded ones", async () => {
  const onChangeStatus = vi.fn();
  render(
    <StatusFilter
      color="blue"
      bucketStatusCount={{ PARTIAL_FUNDING: 2, FUNDED: 1 }}
      statusFilter={["FUNDED"]}
      onChangeStatus={onChangeStatus}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Filter by status" }));
  const partial = await screen.findByRole("checkbox", {
    name: "Partially funded (2)",
  });
  expect(partial).not.toBeChecked();
  fireEvent.click(partial);
  expect(onChangeStatus).toHaveBeenCalledWith(["FUNDED", "PARTIAL_FUNDING"]);
});

it("keeps a selected partial filter removable after its last match disappears", async () => {
  const onChangeStatus = vi.fn();
  render(
    <StatusFilter
      color="blue"
      bucketStatusCount={{ PARTIAL_FUNDING: 0 }}
      statusFilter={["PARTIAL_FUNDING"]}
      onChangeStatus={onChangeStatus}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Filter by status" }));
  fireEvent.click(
    await screen.findByRole("checkbox", { name: "Partially funded (0)" }),
  );
  expect(onChangeStatus).toHaveBeenCalledWith(["HIDE_ALL"]);
});
