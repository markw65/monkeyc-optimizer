import Toybox.Lang;
import Toybox.Math;
import Toybox.Test;
import Toybox.System;

// Repro for #99

var mY as Number = 0;
function rows(y as Float, across as Number) as Number {
    var ty = Math.floor(y).toNumber();
    mY = ty;
    for (var j = ty; j < ty + 3; j++) {
        across++;
        System.println("row " + j);
    }
    return across;
}

(:test)
function testLocalVars(logger as Logger) as Boolean {
    var v = rows(0.0f, 0);
    logger.debug("v = " + v);
    return v == 3;
}
