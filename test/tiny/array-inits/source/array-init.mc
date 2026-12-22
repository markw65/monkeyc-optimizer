import Toybox.Lang;
import Toybox.System;
import Toybox.Test;

var default_regular_array as Array = [null, null, null, null, null, null];
(:notFr235)
var default_byte_array as ByteArray = [0, 0, 0, 0, 0, 0]b;

(:keep)
function unused_array() as Void {
    var x = [1, 2, 3, 4];
}

(:keep)
function local_array() as Long {
    var x = [1, 2, 1, 2, 2, 2, 2];
    var t = 0l;
    for (var i = 0; i < x.size(); i++) {
        System.print(" " + x[i]);
        t += x[i].toLong() << (i * 4);
    }
    System.println("");
    return t;
}

(:keep)
function nested_array() as Long {
    var x = [
        [1, 2, 2, 1, 2, 2, 2],
        [1, 2, 3],
    ];
    var t = 0l;
    for (var i = 0, k = 0; i < x.size(); i++) {
        var y = x[i];
        for (var j = 0; j < y.size(); j++, k++) {
            System.print(" " + y[j]);
            t += y[j].toLong() << (k * 4);
        }
        System.println("");
    }
    return t;
}

(:test,:notFr235)
function testLocalArray(logger as Logger) as Boolean {
    var l = local_array();
    var n = nested_array();
    logger.debug("l = " + l.format("%x"));
    logger.debug("n = " + n.format("%x"));
    return l == 0x2222121l && n == 0x3212221221l;
}
