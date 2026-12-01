"use client";

import { Select, SelectItem, Spinner } from "@nextui-org/react";
import { useSearchParams } from "next/navigation";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.min.css";
import { useState } from "react";
import { api } from "@/trpc/react";
import MatchTimer from "@/app/_components/MatchTimer";

export default function Enroll() {
  const searchParams = useSearchParams();
  const matchId = searchParams.get("id") ?? "";
  const [selectedTeamId, setSelectedTeamId] = useState("");

  const matchQuery = api.matches.getMatchToEnroll.useQuery(
    { matchId },
    { enabled: matchId.length > 0 },
  );
  const match = matchQuery.data;

  const currentUser = api.user.getSingleUserByTeamId.useQuery(
    {
      gameId: match?.gameTitle ?? "",
      pathname: "enroll",
      cat: match?.matchType ?? "",
    },
    { enabled: Boolean(match?.gameTitle && match?.matchType) },
  );
  const teams = currentUser.data?.teams ?? [];

  const enrollTeam = api.matches.enrollTeamToMoneyMatch.useMutation({
    onSuccess: () => {
      toast("Your team accepted the free match.", {
        position: "bottom-right",
        autoClose: 3500,
        closeOnClick: true,
        draggable: false,
        type: "success",
      });
    },
    onError: (error) => {
      toast(error.message, {
        position: "bottom-right",
        autoClose: 5000,
        closeOnClick: true,
        draggable: false,
        type: "error",
      });
    },
  });

  if (!matchId) {
    return <p className="p-6 text-white">Match ID is missing.</p>;
  }
  if (matchQuery.isPending) {
    return <Spinner label="Loading match..." color="warning" />;
  }
  if (matchQuery.isError || !match) {
    return <p className="p-6 text-white">Match could not be loaded.</p>;
  }

  const isPaid = match.matchEntry > 0;
  const rules = match.rules as Record<string, string>[];

  return (
    <div className="container m-auto px-4 pt-2">
      <h1 className="pb-4 text-4xl font-bold text-white">Match Confirmation</h1>
      <p className="mb-2 text-white">
        {isPaid
          ? "Paid match acceptance is temporarily unavailable."
          : "This is a free match."}
      </p>
      <p className="mb-4 text-white">
        <span className="font-semibold">Match:</span> {match.matchName}
      </p>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!selectedTeamId) {
            toast.error("Select a team to continue.");
            return;
          }
          enrollTeam.mutate({
            matchId: match.matchId,
            acceptingTeamId: selectedTeamId,
          });
        }}
      >
        <Select
          label="Select a Team"
          className="max-w-xs"
          selectedKeys={selectedTeamId ? [selectedTeamId] : []}
          onSelectionChange={(keys) =>
            setSelectedTeamId(Array.from(keys)[0]?.toString() ?? "")
          }
          isDisabled={isPaid || currentUser.isPending || teams.length === 0}
          isRequired
        >
          {teams.map((team) => (
            <SelectItem
              key={team.id}
              value={team.id}
              isDisabled={team.id === match.creatorTeamId}
            >
              {team.team_name}
            </SelectItem>
          ))}
        </Select>

        <button
          type="submit"
          className="m-auto mt-4 flex w-64 justify-center rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:bg-slate-500"
          disabled={
            isPaid ||
            !selectedTeamId ||
            enrollTeam.isPending ||
            currentUser.isPending ||
            teams.length === 0
          }
        >
          {enrollTeam.isPending ? "Accepting..." : "Accept Free Match"}
        </button>
      </form>

      <div className="pt-6">
        <h3 className="text-xl font-semibold text-red-600">Rules:</h3>
        {rules.map((rule, index) => {
          const [name, value] = Object.entries(rule)[0] ?? ["", ""];
          return (
            <p key={`${name}-${index}`} className="text-white">
              <span className="font-semibold uppercase text-red-300">
                {name}:
              </span>{" "}
              {value}
            </p>
          );
        })}
        <h3 className="pt-4 text-xl font-semibold text-white">Match Starts:</h3>
        <MatchTimer
          d2={new Date()}
          d1={new Date(match.startTime)}
          color="text-slate-100"
        />
      </div>
      <ToastContainer containerId="enroll-toast" />
    </div>
  );
}
