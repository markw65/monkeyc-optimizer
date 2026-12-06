import Toybox.Lang;
import Toybox.System;
import Toybox.Test;

(:fr235)
enum Foobar {
    FOOBAR_ONE = 1,
    FOOBAR_TWO = 2,
}

(:notFr235)
enum Foobar {
    FOOBAR_ONE = "one",
    FOOBAR_TWO = "two",
}

function expectsAString(s as String) as Void {
    System.println("Got a String: " + s);
}

function expectsANumber(n as Number) as Void {
    System.println("Got a Number: " + n);
}

(:fr235)
function testEnum() as Void {
    expectsANumber(FOOBAR_ONE);
}

(:notFr235)
function testEnum() as Void {
    expectsAString(FOOBAR_ONE);
}

(:test)
function testExcludedEnums(logger as Logger) as Boolean {
    testEnum();
    return true;
}
