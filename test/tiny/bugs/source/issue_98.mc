import Toybox.Lang;
import Toybox.Math;
import Toybox.Test;
import Toybox.System;

// Repro for #98

function loop() as Number {
    var total = 0;
    for (var j = -2; j < 2; j++) {
        total++;
        System.println("row " + j);
    }
    return total;
}

(:test)
function testIpushByte(logger as Logger) as Boolean {
    var v = loop();
    logger.debug("v = " + v);
    return v == 4;
}
