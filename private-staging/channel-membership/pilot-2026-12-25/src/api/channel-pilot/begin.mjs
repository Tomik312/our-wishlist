import {createPilotHandler,pilotConfigFromEnv} from '../../server/channel-pilot.mjs';
export default {fetch:createPilotHandler(pilotConfigFromEnv(process.env))};
