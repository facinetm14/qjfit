import { Router } from "express";
import { z } from "zod";
import type { OfferAvailabilityReader } from "../../../../application/ports/offer-availability-reader.port.js";

const body = z.object({
  ids: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u)).min(1).max(100),
}).strict();

export function createOfferAvailabilityRouter(reader: OfferAvailabilityReader): Router {
  const router = Router();
  router.post("/", async (req, res, next) => {
    const input = body.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: "Identifiants d’offres invalides." });
      return;
    }
    const ids = [...new Set(input.data.ids)];
    try {
      const byId = await reader.readAvailability(ids, Date.now());
      const offers = ids.map(id => {
        const value = byId.get(id);
        return value?.status === "active"
          ? { id, status: value.status, source: value.source, url: value.url }
          : { id, status: value?.status ?? "unverified" };
      });
      res.json({ offers });
    } catch (error) {
      next(error);
    }
  });
  return router;
}
