import { PiWebApp } from "./components/PiWebApp";
import { installPromptCapture } from "./installPromptCapture";

document.body.append(new PiWebApp());
installPromptCapture.start(window);
