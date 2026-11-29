import Toybox.Lang;
import Toybox.System;

function foo(x as String) {
    System.println(x);
}

function buz() as Number {
    try {
        foo("what");
        return 2;
    } catch (ex instanceof Lang.InvalidValueException) {
        return ex.getErrorMessage() == "Hello" ? 2 : 3;
    } catch (ex) {
        if (ex instanceof Lang.SerializationException) {
            return 1;
        }
        return 0;
    }
}
