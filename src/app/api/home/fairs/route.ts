import { get_food_fairs } from "../../../../features/home/food_fairs_server";

export async function GET() {
  return Response.json(await get_food_fairs(), { headers: { "Cache-Control": "private, no-store" } });
}
