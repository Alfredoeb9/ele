"use client"

import { TableCell, TableRow } from "@nextui-org/react";
import React from "react"

const SkeletonRow = ({ columns }: { columns: number }) => {
    return (
      <div>
        {Array.from({ length: columns }).map((_, index) => (
          <div key={index}>
            <div className="h-4 w-full bg-gray-200 animate-pulse rounded"></div>
          </div>
        ))}
      </div>
    );
};

export default SkeletonRow;
