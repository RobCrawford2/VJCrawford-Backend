/**
 * All /matters routes. Each area's file adds its routes to the shared router;
 * they're loaded in this order, which is the order requests are matched in.
 */
const { router } = require("./shared");

require("./core");
require("./drafting");
require("./stages");
require("./documents");
require("./enquiries");
require("./tasks");
require("./items");

module.exports = router;
