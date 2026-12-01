import { z } from "zod";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import { tickets } from "@/server/db/schema";
import { and, eq } from "drizzle-orm";

export const ticketRouter = createTRPCRouter({
    createNewTicket: protectedProcedure
    .input(
      z.object({
        text: z.string().min(1),
        cat: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        const ticketId = crypto.randomUUID();
        const newTicket = await ctx.db.insert(tickets).values({
          id: ticketId,
          body: input.text,
          userId: ctx.session?.user.id,
          userEmail: ctx.session?.user.email!,
          createdById: ctx.session?.user.username,
          category: input.cat,
          status: "Open",
        });

        return newTicket;
      } catch (error) {
        throw new Error(error as string);
      }
    }),

    editTicket: protectedProcedure
    .input(
      z.object({
        ticketId: z.string().min(1),
        text: z.string().min(1),
        cat: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
        const ticket = await ctx.db.update(tickets)
                                .set({ body: input.text })
                                .where(and(eq(tickets.userId, ctx.session?.user.id), 
                                            eq(tickets.id, input.ticketId))).returning();
        
        return ticket;
    })
})