import type { P13nEntry } from "./prisma-p13n.repository";

export abstract class GetP13nRepo {
  abstract getP13n(p13nId: string): Promise<P13nEntry | undefined>;
}
