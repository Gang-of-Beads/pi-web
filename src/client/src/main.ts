import { installPromptCapture } from "./installPromptCapture";
import { bootFrontend } from "./frontends/bootFrontend";

bootFrontend();
installPromptCapture.start(window);
