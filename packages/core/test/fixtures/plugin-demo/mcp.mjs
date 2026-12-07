// A test plugin: one new data function and one extended base function (the core's register(api)).
export default function register(api) {
  const z = api.z;
  api.addTool({
    name: "count_pages", title: "Pages counted", description: "The latest week's page count plus a number.", path: "extra/count",
    input: { plus: z.number().default(0) },
    run: async (a) => ({ pages: (await api.call("get_site_overview", {})).pages + a.plus }),
  });
  api.extendTool("get_site_overview", { describe: "With a plugin note.", run: (out) => ({ ...out, note: `plugin says ${api.config.note ?? "-"}` }) });
}
