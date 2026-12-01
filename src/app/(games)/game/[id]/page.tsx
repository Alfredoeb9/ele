"use client";

import { api } from "@/trpc/react";
import { usePathname } from "next/navigation";
import { SelectItem, Select } from "@nextui-org/react";
import { useEffect, useState } from "react";
import { tabs } from "@/lib/sharedData";
import GameTabs from "./GameTabs";
import Link from "next/link";
import Image from "next/image";
import { ToastContainer, toast } from "react-toastify";
import { RouterOutputs } from "@/trpc/shared";
import { formatGameNameFromPath } from "@/lib/utils/utils";

type GameData = RouterOutputs["games"]["getSingleGame"];
type Tournament = GameData["tournaments"][0];
type MoneyMatch = GameData["moneyMatches"][0];
type NonCashMatch = GameData["nonCashMatches"][0];

type RenderDataType = Tournament | MoneyMatch | NonCashMatch;

function isTournamentType(data: RenderDataType): data is Tournament {
  return 'id' in data && 'name' in data && 'game' in data;
}

function isMoneyMatchType(data: RenderDataType): data is MoneyMatch {
  return 'matchId' in data && 'matchEntry' in data;
}

function isNonCashMatchType(data: RenderDataType): data is NonCashMatch {
  return 'matchId' in data && !('matchEntry' in data);
}

export default function Game() {
  const pathname = usePathname();
  const [value, setValue] = useState("Community Tournaments");
  const [renderData, setRenderData] = useState<RenderDataType[]>([]);
  const [active, setActive] = useState<string>("community tournaments");
  const [gameFromPath, setGameFromPath] = useState<string>("");

  useEffect(() => {
    const formattedGameName = formatGameNameFromPath(pathname).toLowerCase(); // Normalize to lowercase
    setGameFromPath(formattedGameName);
  }, [pathname]);

  const allGames = api.games.getAllGames.useQuery();

  const gameData = api.games.getSingleGame.useQuery(
    { gameName: gameFromPath },
    { 
      enabled: gameFromPath.length > 0,
      retry: (failureCount, error) =>
        error.data?.code === "INTERNAL_SERVER_ERROR" &&
        failureCount < 2, 
    },
  );

  useEffect(() => {
    if (gameData.isError || allGames.isError) {
      toast(
        "There was an error with this service, please refresh or submit a support ticket",
        {
          position: "bottom-right",
          autoClose: 5000,
          closeOnClick: true,
          draggable: false,
          type: "error",
          toastId: "game-error",
        },
      );
    }
  }, [gameData.isError, allGames.isError]);

  useEffect(() => {
    if (!gameData.data) return;

    if (value === "Community Tournaments") {
      setRenderData(gameData.data.tournaments || []);
    } else if (value === "Cash Matches") {
      setRenderData(gameData.data.moneyMatches || []);
    } else if (value === "XP Matches") {
      setRenderData(gameData.data.nonCashMatches || []);
    }
  }, [value, gameData.data]);

  if (gameData.isLoading) {
    return (
      <main className="bg-neutral-600 flex items-center justify-center min-h-screen">
        <div className="text-white text-xl">Loading game data...</div>
      </main>
    );
  }

  const games = allGames?.data ?? [];
  const currentGame = gameData.data?.game;

  const normalizedGameFromPath = gameFromPath.toLowerCase();
  const isGameInCollection = games.some(
    (game) => game.game.replaceAll(" ", "-").toLowerCase() === normalizedGameFromPath
  );

  console.log("gameFromPath", gameFromPath)
  console.log("normalizedGameFromPath", normalizedGameFromPath)
  console.log("isGameInCollection", isGameInCollection)

  return (
    <main className="bg-neutral-600">
      <div
        style={{
          backgroundImage: `url(/images/${gameFromPath.replaceAll(" ", "_")}_team_background.png)`,
        }}
        className={`relative z-0 h-[300px] w-full from-white to-neutral-400 bg-cover bg-no-repeat object-cover after:relative after:left-0 after:top-0 after:block after:h-full after:w-full after:bg-gradient-to-br after:opacity-50`}
      ></div>

      <div className="relative mt-[-150px] py-3">
        <div className="container relative z-20 m-auto">
          <div className="relative">
            <ul className="flex flex-row justify-center gap-3">
              {tabs.map((tab) => (
                <GameTabs
                  key={tab.id}
                  {...tab}
                  isActive={active === tab.id}
                  setActive={setActive}
                  setValue={setValue}
                />
              ))}
            </ul>

            <div className="absolute right-5 flex w-36 justify-end">
              <Select
                label="Game Drop down"
                defaultSelectedKeys={currentGame ? [currentGame.id] : []}
                disabledKeys={currentGame ? [currentGame.id] : []}
                selectionMode="single"
              >
                {games.map((game) => {
                  const value = game.game.replaceAll(" ", "-").toLowerCase();
                  return (
                    <SelectItem
                      href={`/game/${value}?tab=community+tournaments`}
                      key={game.id}
                      value={value}
                    >
                      {game.game}
                    </SelectItem>
                  )
                })}
              </Select>
            </div>

            <div className="pt-4">
              <h2 className="text-xl font-bold text-white md:text-2xl lg:text-3xl">
                UPCOMING {value.toUpperCase()}
              </h2>
              <div className="block gap-2 pt-4 md:flex">
                {renderData.length <= 0 ? (
                  <p>
                    There are no {value.split(" ")[1]} at this time. Please
                    check back later
                  </p>
                ) : (
                  <>
                    {renderData?.map(
                      (data: RenderDataType) => (
                        <div
                          key={isTournamentType(data) ? data.id : data.matchId}
                          className="m-3 flex h-[200px] rounded-xl bg-slate-800 p-2 md:w-[32.3%]"
                        >
                          <Image
                            src={`/images/${isTournamentType(data) ? data.game.replaceAll(" ", "_") : data.gameTitle.replaceAll(" ", "_")}.png`}
                            alt={`${isTournamentType(data) ? data.game : data.gameTitle} placeholder image`}
                            width={50}
                            height={50}
                            className="mr-2 w-[25%] rounded-md object-contain"
                          />
                          <div className="m-auto w-[84%] text-white">
                            <h2 className="text-base">
                              <span className="pr-1 font-semibold text-white">
                                Name:
                              </span>
                              {isTournamentType(data)
                                ? data.name
                                : data.matchName}
                            </h2>
                            <p className="text-slate-200">
                              <span className="font-semibold text-white">
                                Date:{" "}
                              </span>
                              {new Date(
                                isTournamentType(data)
                                  ? (data.start_time as string | number | Date)
                                  : (data.startTime as string | number | Date),
                              ).toDateString()}
                            </p>
                            <p className="text-slate-200">
                              <span className="font-semibold text-white">
                                Time:
                              </span>{" "}
                              {new Date(
                                isTournamentType(data)
                                  ? (data.start_time as string | number | Date)
                                  : (data.startTime as string | number | Date),
                              ).toLocaleTimeString()}
                            </p>
                            <p className="pb-4 text-slate-200">
                              <span className="font-semibold text-white">
                                Prize:
                              </span>{" "}
                              $
                              {isTournamentType(data) 
                                ? data.prize 
                                : isMoneyMatchType(data) 
                                  ? data.matchEntry 
                                  : 0
                              }
                            </p>
                            <Link
                              href={`${isTournamentType(data) ? "/tournaments/" + data.id : "/money-match/" + data.matchId}`}
                              className="rounded-xl bg-red-500 p-2 text-sm sm:p-1 sm:text-base"
                            >
                              View {value.split(" ")[1]}
                            </Link>
                          </div>
                        </div>
                      ),
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <ToastContainer containerId={"game-toast-container"} />
    </main>
  );
}
