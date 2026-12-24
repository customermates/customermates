import { POSTGRES_IMAGES } from "../verify/lib/postgres.mjs";

export const DEV_DATABASE = {
  product: "customermates",
  databaseName: "customermates",
  labelPrefix: "com.customermates",
  major: 17,
  image: POSTGRES_IMAGES[17],
};
